import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

export const runtime = "nodejs";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

function cleanJSON(text: string) {
  return text.replace(/```json/gi, "").replace(/```/g, "").trim();
}

async function fileToBase64(file: File) {
  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  return buffer.toString("base64");
}

/* -------------------- GEMINI HELPERS -------------------- */

type BillMonth = {
  label: string; // e.g. "JUN-25"
  kwh: number;   // e.g. 447
};

async function extractBillInfo(file: File) {
  const base64 = await fileToBase64(file);
  const mime = file.type || "image/jpeg";
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const prompt = `
You are a data extraction assistant for Malaysian Tenaga Nasional (TNB) domestic electricity bills.

From THIS bill image, do TWO things:

1. Find the big box labelled "Jumlah Bil Anda (RM)" (or very similar wording).
   - Read the Ringgit amount for the CURRENT BILL ONLY (for example 85.45).
   - Ignore any "Baki Terdahulu", "Caj Semasa", "Pelarasan" breakdowns.

2. Find the 6-month usage summary table under "Caj Dan Penggunaan Bulanan Elektrik Anda Bagi Tempoh 6 Bulan",
   specifically the small table under "Penggunaan (kWh)".
   - There is a row of months (e.g. JUN-25, JUL-25, ... NOV-25).
   - Directly below each month there is a kWh value (e.g. 447, 188, ... 134).
   - Read ALL visible month labels and their kWh values from LEFT to RIGHT.

Return STRICT JSON ONLY in EXACTLY this shape:

{
  "total_amount_rm": 85.45,
  "months": [
    { "label": "JUN-25", "kwh": 447 },
    { "label": "JUL-25", "kwh": 188 },
    { "label": "OGO-25", "kwh": 352 },
    { "label": "SEP-25", "kwh": 316 },
    { "label": "OKT-25", "kwh": 270 },
    { "label": "NOV-25", "kwh": 134 }
  ]
}

Rules:
- Replace the example values with the REAL values from this bill.
- "months" MUST be an array ordered from LEFT to RIGHT exactly as shown in the table.
- "kwh" MUST be numeric (integer) values.
- If some month cannot be read, still include it but set its "kwh" to null.
- If the table cannot be found at all, set "months" to an empty array.
- Do NOT include any extra keys or text.
`;

  const result = await model.generateContent([
    { text: prompt },
    { inlineData: { data: base64, mimeType: mime } },
  ]);

  const rawTxt = result.response.text() || "{}";
  let raw = cleanJSON(rawTxt);

  let json: any = {};
  try {
    json = JSON.parse(raw);
  } catch {}

  const months: BillMonth[] = Array.isArray(json.months)
    ? json.months
        .map((m: any) => ({
          label: typeof m?.label === "string" ? m.label : "",
          kwh:
            typeof m?.kwh === "number" && isFinite(m.kwh) && m.kwh >= 0
              ? m.kwh
              : null,
        }))
        .filter((m: BillMonth) => m.label)
    : [];

  return {
    total_amount_rm:
      typeof json.total_amount_rm === "number" ? json.total_amount_rm : null,
    months,
    raw_text: rawTxt,
  };
}

async function extractFourMeterReadings(file: File) {
  const base64 = await fileToBase64(file);
  const mime = file.type || "image/jpeg";
  const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

  const prompt = `
You are a precise electricity meter reading assistant.

The image shows 4 single-phase electricity meters mounted on a board in this fixed layout:

- TOP LEFT   : Room B2
- TOP RIGHT  : Room B3
- BOTTOM LEFT: Room B4
- BOTTOM RIGHT: Room B1

Each meter has a digital kWh display.

Tasks:
1. Read the main kWh value from each of the 4 meters, including any decimal part (e.g. 1445.1).
2. Return JSON ONLY in this exact structure (numbers only, no units):

{
  "B1": 1445.1,
  "B2": 1387.3,
  "B3": 1083.0,
  "B4": 520.8
}

Rules:
- Replace the example numbers with the real readings from this photo.
- You MUST preserve the decimal part if it is shown on the meter.
- If you cannot read a meter confidently, set that room value to null.
- Do not include any extra keys or text.
`;

  const result = await model.generateContent([
    { text: prompt },
    { inlineData: { data: base64, mimeType: mime } },
  ]);

  const rawTxt = result.response.text() || "{}";
  let raw = cleanJSON(rawTxt);

  let json: any = {};
  try {
    json = JSON.parse(raw);
  } catch {}

  return {
    B1: json.B1 ?? null,
    B2: json.B2 ?? null,
    B3: json.B3 ?? null,
    B4: json.B4 ?? null,
  };
}

/* --------------------------- MAIN ROUTE --------------------------- */

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();

    const billFile = formData.get("bill") as File | null;
    const prevFile = formData.get("prev") as File | null;
    const currFile = formData.get("curr") as File | null;

    if (!billFile || !prevFile || !currFile) {
      return NextResponse.json(
        { error: "Please upload bill, previous board, and current board." },
        { status: 400 }
      );
    }

    /* -------- 0) MONTHS TO SUM (FROM CLIENT) ---------- */
    const monthsToSumRaw = Number(formData.get("months_to_sum") || 1);
    let monthsToSum = Number.isFinite(monthsToSumRaw) ? monthsToSumRaw : 1;
    if (monthsToSum < 1) monthsToSum = 1;
    if (monthsToSum > 6) monthsToSum = 6; // safety cap

    /* -------- 1) BILL ---------- */
    const billInfo = await extractBillInfo(billFile);
    if (!billInfo.total_amount_rm) {
      return NextResponse.json(
        {
          error: "Failed to read TNB bill values.",
          bill_raw: billInfo,
          note: "Gemini did not return a valid total_amount_rm.",
        },
        { status: 400 }
      );
    }

    const months: BillMonth[] = billInfo.months || [];
    if (!months.length) {
      return NextResponse.json(
        {
          error:
            "Could not read the 6-month usage table (Penggunaan kWh) from the bill.",
          bill_raw: billInfo,
        },
        { status: 400 }
      );
    }

    // Adjust monthsToSum based on how many months we actually got
    monthsToSum = Math.min(monthsToSum, months.length);

    const selectedMonths = months.slice(-monthsToSum); // last N months
    const totalHouseKwh = selectedMonths.reduce(
      (sum, m) => sum + (m.kwh || 0),
      0
    );

    const totalAmountRm = Number(billInfo.total_amount_rm);
    const rateRmPerKwh =
      totalHouseKwh > 0 ? totalAmountRm / totalHouseKwh : 0;

    /* -------- 2) METER READINGS ---------- */
    const prevReadings = await extractFourMeterReadings(prevFile);
    const currReadings = await extractFourMeterReadings(currFile);

    const ROOMS = ["B1", "B2", "B3", "B4"] as const;

    /* -------- 3) PEOPLE PER ROOM ---------- */
    const peopleMap: Record<string, number> = {};
    for (const r of ROOMS) {
      peopleMap[r] = Number(formData.get(`people_${r}`) || 0);
    }

    const totalPeople = ROOMS.reduce(
      (sum, r) => sum + (peopleMap[r] || 0),
      0
    );
    if (totalPeople <= 0) {
      return NextResponse.json(
        { error: "Total number of people is 0. Please enter at least one." },
        { status: 400 }
      );
    }

    /* -------- 4) RAW USAGE + GHOST USAGE ---------- */
    const perRoomRaw = ROOMS.map((room) => {
      const prevVal = Number(prevReadings[room] ?? 0);
      const currVal = Number(currReadings[room] ?? 0);

      let raw = currVal - prevVal;
      if (!isFinite(raw) || raw < 0) raw = 0;

      const people = peopleMap[room];
      const isGhost = people === 0 && raw > 0.01;

      return {
        room,
        prev_reading: prevVal,
        curr_reading: currVal,
        people,
        raw_usage_kwh: raw,
        ghost_usage_kwh: isGhost ? raw : 0,
        inside_usage_kwh: people > 0 ? raw : 0,
      };
    });

    const ghostUsageTotal = perRoomRaw.reduce(
      (s, r) => s + r.ghost_usage_kwh,
      0
    );
    const insideTotal = perRoomRaw.reduce(
      (s, r) => s + r.inside_usage_kwh,
      0
    );

    /* -------- 5) OUTSIDE USAGE ---------- */
    let outsideBase = totalHouseKwh - insideTotal;
    if (!isFinite(outsideBase) || outsideBase < 0) outsideBase = 0;

    const outside_kwh = outsideBase + ghostUsageTotal;
    const outside_kwh_per_person = outside_kwh / totalPeople;

    /* -------- 6) FINAL PER-ROOM COMPUTATION ---------- */
    const finalRooms = perRoomRaw.map((r) => {
      if (r.people === 0) {
        // empty room — charge nothing
        return {
          ...r,
          outside_share_kwh: 0,
          total_kwh: 0,
          amount_rm: 0,
          per_person_kwh: 0,
          per_person_rm: 0,
        };
      }

      const inside = r.inside_usage_kwh;
      const outsideShare = outside_kwh_per_person * r.people;
      const totalKwh = inside + outsideShare;
      const amountRm = totalKwh * rateRmPerKwh;

      return {
        ...r,
        outside_share_kwh: Number(outsideShare.toFixed(4)),
        total_kwh: Number(totalKwh.toFixed(4)),
        amount_rm: Number(amountRm.toFixed(2)),
        per_person_kwh: Number((totalKwh / r.people).toFixed(4)),
        per_person_rm: Number((amountRm / r.people).toFixed(2)),
      };
    });

    /* -------- 7) WARNINGS ---------- */
    const warnings: string[] = [];
    perRoomRaw.forEach((r) => {
      if (r.ghost_usage_kwh > 0) {
        warnings.push(
          `Warning: Room ${r.room} has ${r.ghost_usage_kwh.toFixed(
            2
          )} kWh usage but 0 people. This usage was added to shared outside usage.`
        );
      }
    });

    const monthsLabels = selectedMonths.map((m) => m.label);

    /* -------- RESPONSE ---------- */
    return NextResponse.json({
      bill: {
        total_kwh_used: totalHouseKwh,
        total_amount_rm: totalAmountRm,
        months_count: monthsToSum,
        months_labels: monthsLabels,
      },
      totals: {
        total_inside_kwh: Number(insideTotal.toFixed(4)),
        total_outside_kwh: Number(outside_kwh.toFixed(4)),
        total_people: totalPeople,
        outside_kwh_per_person: Number(
          outside_kwh_per_person.toFixed(4)
        ),
      },
      rooms: finalRooms,
      warnings: warnings.length > 0 ? warnings : undefined,
    });
  } catch (err: any) {
    console.error(err);
    return NextResponse.json(
      { error: "Server error", detail: err?.message },
      { status: 500 }
    );
  }
}
