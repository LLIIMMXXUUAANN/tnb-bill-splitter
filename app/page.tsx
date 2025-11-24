"use client";

import { FormEvent, useState } from "react";

const ROOM_IDS = ["B1", "B2", "B3", "B4"] as const;
type RoomId = (typeof ROOM_IDS)[number];

type RoomResult = {
  room: string;
  prev_reading: number;
  curr_reading: number;

  // New fields
  people: number;
  raw_usage_kwh: number;
  ghost_usage_kwh: number;

  inside_usage_kwh: number;
  outside_share_kwh: number;
  total_kwh: number;
  amount_rm: number;

  per_person_kwh: number;
  per_person_rm: number;
};

type ApiResult = {
  bill?: {
    total_kwh_used: number | null;
    total_amount_rm: number | null;

    // NEW: how many months we summed + labels
    months_count?: number | null;
    months_labels?: string[]; // e.g. ["OCT-25", "NOV-25"]
  };
  totals?: {
    total_inside_kwh: number;
    total_outside_kwh: number;
    total_people?: number;
    outside_kwh_per_person?: number;
  };
  rooms?: RoomResult[];

  bill_raw?: any;
  note?: string;
  error?: string;
  warnings?: string[];
};

export default function HomePage() {
  const [billFile, setBillFile] = useState<File | null>(null);
  const [prevFile, setPrevFile] = useState<File | null>(null);
  const [currFile, setCurrFile] = useState<File | null>(null);

  // Number of people per room (default 1 each)
  const [people, setPeople] = useState<Record<RoomId, number>>({
    B1: 1,
    B2: 1,
    B3: 1,
    B4: 1,
  });

  // NEW: how many months of usage to sum from the 6-month chart (1–6)
  const [monthsToSum, setMonthsToSum] = useState<number>(1);

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ApiResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleBillChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    setBillFile(file);
  }

  function handlePrevChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    setPrevFile(file);
  }

  function handleCurrChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    setCurrFile(file);
  }

  function handlePeopleChange(room: RoomId, value: string) {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) {
      return;
    }
    setPeople((prev) => ({
      ...prev,
      [room]: num,
    }));
  }

  function handleMonthsChange(value: string) {
    const num = Number(value);
    if (!Number.isFinite(num)) return;
    // Clamp on client side to [1, 6]; server also clamps again
    const clamped = Math.min(Math.max(num, 1), 6);
    setMonthsToSum(clamped);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!billFile || !prevFile || !currFile) {
      setError(
        "Please upload bill, previous meter board, and current meter board."
      );
      return;
    }

    // At least one person must stay in the house
    const totalPeople = ROOM_IDS.reduce(
      (sum, room) => sum + (people[room] ?? 0),
      0
    );
    if (totalPeople <= 0) {
      setError("Total number of people is 0. Please enter at least one person.");
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("bill", billFile);
      formData.append("prev", prevFile);
      formData.append("curr", currFile);

      // Attach people per room for backend
      ROOM_IDS.forEach((room) => {
        formData.append(`people_${room}`, String(people[room] ?? 0));
      });

      // NEW: attach months to sum
      formData.append("months_to_sum", String(monthsToSum));

      const res = await fetch("/api/process-bill", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      setResult(data);

      if (!res.ok) {
        setError(data.error || "Something went wrong");
      } else {
        setError(null);
      }
    } catch (err: any) {
      setError(err?.message || "Request failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* Outer card */}
        <div className="space-y-6 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 sm:p-7">
          {/* Header */}
          <header className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2">
                <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">
                  TNB Room Bill Splitter
                </h1>
              </div>
              <p className="text-sm text-slate-600">
                Upload your TNB bill and meter photos, then enter the number of
                people in each room to calculate a fair electric bill per room
                and per person.
              </p>
            </div>
          </header>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-4">
              {/* Step 1 */}
              <div className="flex gap-3">
                <div className="mt-1 flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                  1
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">
                      Upload TNB Bill
                    </p>
                    {billFile && (
                      <span className="max-w-[160px] truncate text-right text-xs text-slate-500">
                        {billFile.name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Use the screenshot showing{" "}
                    <span className="font-semibold">
                      “Jumlah Bil Anda (RM)”
                    </span>{" "}
                    and the 6-month usage graph.
                  </p>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleBillChange}
                    className="mt-1 block w-full cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:border-slate-400"
                  />
                </div>
              </div>

              {/* Step 2 */}
              <div className="flex gap-3">
                <div className="mt-1 flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                  2
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">
                      Upload previous meter board
                    </p>
                    {prevFile && (
                      <span className="max-w-[160px] truncate text-right text-xs text-slate-500">
                        {prevFile.name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Layout:{" "}
                    <span className="font-semibold">
                      top-left B2, top-right B3, bottom-left B4, bottom-right
                      B1
                    </span>
                    .
                  </p>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePrevChange}
                    className="mt-1 block w-full cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:border-slate-400"
                  />
                </div>
              </div>

              {/* Step 3 */}
              <div className="flex gap-3">
                <div className="mt-1 flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                  3
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">
                      Upload current meter board
                    </p>
                    {currFile && (
                      <span className="max-w-[160px] truncate text-right text-xs text-slate-500">
                        {currFile.name}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Same layout as previous board.
                  </p>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleCurrChange}
                    className="mt-1 block w-full cursor-pointer rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:border-slate-400"
                  />
                </div>
              </div>

              {/* Step 4: Number of people per room */}
              <div className="flex gap-3">
                <div className="mt-1 flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                  4
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">
                      Number of people in each room
                    </p>
                    <p className="text-xs text-slate-500">
                      Outside usage is shared equally by{" "}
                      <span className="font-semibold">
                        all people in the house
                      </span>
                      .
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {ROOM_IDS.map((room) => (
                      <div
                        key={room}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                      >
                        <p className="text-xs font-medium text-slate-700">
                          Room {room}
                        </p>
                        <input
                          type="number"
                          min={0}
                          value={people[room] ?? 0}
                          onChange={(e) =>
                            handlePeopleChange(room, e.target.value)
                          }
                          className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                        />
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          0 = empty room
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Step 5: How many months to extract from bill */}
              <div className="flex gap-3">
                <div className="mt-1 flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                  5
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-slate-900">
                      How many months are included in this bill?
                    </p>
                  </div>
                  <p className="text-xs text-slate-500">
                    We will sum the usage of the{" "}
                    <span className="font-semibold">
                      latest N months from the 6-month usage chart
                    </span>{" "}
                    on the right. For example, if the owner only sends the bill
                    after 2 months, set this to <strong>2</strong>.
                  </p>
                  <div className="flex max-w-xs items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={monthsToSum}
                      onChange={(e) => handleMonthsChange(e.target.value)}
                      className="block w-20 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                    />
                    <span className="text-xs text-slate-500">
                      Allowed range: 1–6 months
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                Once all three images, headcount, and months are set, click the
                button to calculate the split.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/60 border-t-transparent" />
                )}
                {loading ? "Processing…" : "Calculate bill split"}
              </button>
            </div>
          </form>

          {/* Error box */}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <p className="font-medium">Could not complete calculation</p>
              <p className="mt-1">{error}</p>

              {result?.bill_raw && (
                <details className="mt-2 text-xs">
                  <summary className="cursor-pointer font-medium">
                    Debug details (Gemini raw output)
                  </summary>
                  <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-red-100 p-2 text-[11px] leading-snug">
                    {JSON.stringify(result.bill_raw, null, 2)}
                  </pre>
                </details>
              )}
            </div>
          )}

          {/* Result section */}
          {result && result.bill && result.totals && result.rooms && (
            <section className="space-y-4 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold text-slate-900">
                    Bill split result
                  </h2>
                  {result.bill.months_count && result.bill.months_labels && (
                    <p className="text-xs text-slate-500">
                      Using{" "}
                      <span className="font-semibold">
                        last {result.bill.months_count}{" "}
                        {result.bill.months_count === 1 ? "month" : "months"}
                      </span>
                      :{" "}
                      <span className="font-semibold">
                        {result.bill.months_labels.join(", ")}
                      </span>
                    </p>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Each person pays: room inside usage ÷ people in room + equal
                  share of outside usage.
                </p>
              </div>

              {/* Warnings (e.g. ghost usage in empty rooms) */}
              {result.warnings && result.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <p className="text-[13px] font-medium">Warnings</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {result.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Summary cards */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl bg-slate-900 px-4 py-3 text-slate-50">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-300">
                    Bill overview
                  </p>
                  <div className="mt-2 space-y-1">
                    <p className="text-sm">
                      Total usage:{" "}
                      <span className="font-semibold">
                        {result.bill.total_kwh_used} kWh
                      </span>
                    </p>
                    <p className="text-sm">
                      Total amount:{" "}
                      <span className="font-semibold">
                        RM {result.bill.total_amount_rm?.toFixed(2)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Usage breakdown
                  </p>
                  <div className="mt-2 space-y-1">
                    <p className="text-sm text-slate-700">
                      Inside (rooms):{" "}
                      <span className="font-semibold">
                        {result.totals.total_inside_kwh} kWh
                      </span>
                    </p>
                    <p className="text-sm text-slate-700">
                      Outside (shared):{" "}
                      <span className="font-semibold">
                        {result.totals.total_outside_kwh} kWh
                      </span>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                    Headcount & outside share
                  </p>
                  <div className="mt-2 space-y-1 text-sm text-slate-700">
                    <p>
                      Total people:{" "}
                      <span className="font-semibold">
                        {result.totals.total_people ?? "-"}
                      </span>
                    </p>
                    <p>
                      Outside per person:{" "}
                      <span className="font-semibold">
                        {result.totals.outside_kwh_per_person != null
                          ? `${result.totals.outside_kwh_per_person.toFixed(
                              2
                            )} kWh`
                          : "-"}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Room chips */}
              <div className="mt-1 flex flex-wrap gap-2">
                {result.rooms.map((room) => (
                  <div
                    key={room.room}
                    className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-800"
                  >
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-[11px] text-white">
                      {room.room}
                    </span>
                    <span>
                      {room.people}{" "}
                      {room.people === 1 ? "person" : "people"} · RM{" "}
                      {room.per_person_rm.toFixed(2)} each · total RM{" "}
                      {room.amount_rm.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="min-w-[820px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs font-medium uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Room</th>
                      <th className="px-3 py-2 text-right">People</th>
                      <th className="px-3 py-2 text-right">Prev (kWh)</th>
                      <th className="px-3 py-2 text-right">Curr (kWh)</th>
                      <th className="px-3 py-2 text-right">Inside</th>
                      <th className="px-3 py-2 text-right">Outside</th>
                      <th className="px-3 py-2 text-right">Total</th>
                      <th className="px-3 py-2 text-right">Amount (RM)</th>
                      <th className="px-3 py-2 text-right">
                        Per person (RM)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {result.rooms.map((room) => (
                      <tr key={room.room} className="hover:bg-slate-50/60">
                        <td className="px-3 py-2 text-sm font-medium text-slate-900">
                          {room.room}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.people}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.prev_reading.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.curr_reading.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.inside_usage_kwh.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.outside_share_kwh.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.total_kwh.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm font-semibold text-slate-900">
                          {room.amount_rm.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-sm text-slate-700">
                          {room.per_person_rm.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        {/* Tiny footer */}
        <p className="mt-4 text-center text-xs text-slate-400">
          Built for 110-1, Meadow Park, Kampar · Powered by Gemini 2.5
        </p>
      </div>
    </main>
  );
}
