"use client";

import * as React from "react";
import { useAction } from "@/components/forms/action-form";
import { saveBookingSettings } from "@/server/actions/meetings";
import type { BookingRules } from "@/server/booking/slots";

/**
 * Open hours and booking rules (owner, 2026-12-04). Saving updates the website's time
 * picker at once: the slots endpoint reads these rules on every request.
 */
const DAYS: [string, string][] = [
  ["1", "Monday"],
  ["2", "Tuesday"],
  ["3", "Wednesday"],
  ["4", "Thursday"],
  ["5", "Friday"],
  ["6", "Saturday"],
  ["0", "Sunday"],
];
const inp = "rounded-md border surface-3 px-2 min-h-8 text-[16px] sm:text-[13.5px]";

function Num({ label, value, set, opts }: { label: string; value: number | null; set: (n: number | null) => void; opts: [number | null, string][] }) {
  return (
    <label className="block">
      <span className="block text-3 text-[11.5px] uppercase tracking-[0.06em] font-medium mb-1">{label}</span>
      <select value={value ?? ""} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))} className={`${inp} w-full`}>
        {opts.map(([v, l]) => (
          <option key={l} value={v ?? ""}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

export function HoursEditor({ initial, connected }: { initial: BookingRules; connected: boolean }) {
  const [r, setR] = React.useState<BookingRules>(initial);
  const [topicsText, setTopicsText] = React.useState(initial.topics.join("\n"));
  const [saved, setSaved] = React.useState(false);
  const a = useAction(saveBookingSettings, { onSuccess: () => setSaved(true) });
  const upd = (p: Partial<BookingRules>) => {
    setSaved(false);
    setR((x) => ({ ...x, ...p }));
  };
  const setDay = (k: string, d: BookingRules["hours"][string]) => upd({ hours: { ...r.hours, [k]: d } });

  return (
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <div className="surface border rounded-2xl p-4">
        <h3 className="font-bold text-[15px] mb-2">Weekly open hours</h3>
        <div className="space-y-2">
          {DAYS.map(([k, label]) => {
            const d = r.hours[k] ?? { on: false, ranges: [] };
            return (
              <div key={k} className="flex flex-wrap items-center gap-2 border-b pb-2">
                <label className="w-[110px] flex items-center gap-2 font-semibold text-[14px]">
                  <input type="checkbox" checked={d.on} onChange={(e) => setDay(k, { on: e.target.checked, ranges: e.target.checked && !d.ranges.length ? [["09:00", "17:00"]] : d.ranges })} />
                  {label}
                </label>
                {d.on ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {d.ranges.map(([a1, b1], i) => (
                      <span key={i} className="inline-flex items-center gap-1">
                        <input type="time" value={a1} step={900} onChange={(e) => setDay(k, { on: true, ranges: d.ranges.map((x, j) => (j === i ? [e.target.value, x[1]] : x)) })} className={inp} />
                        –
                        <input type="time" value={b1} step={900} onChange={(e) => setDay(k, { on: true, ranges: d.ranges.map((x, j) => (j === i ? [x[0], e.target.value] : x)) })} className={inp} />
                        {d.ranges.length > 1 && (
                          <button type="button" aria-label="Remove hours" onClick={() => setDay(k, { on: true, ranges: d.ranges.filter((_, j) => j !== i) })} className="text-3 px-1">
                            ✕
                          </button>
                        )}
                      </span>
                    ))}
                    {d.ranges.length < 4 && (
                      <button type="button" onClick={() => setDay(k, { on: true, ranges: [...d.ranges, ["13:00", "17:00"]] })} className="text-[12.5px] text-[var(--accent)] font-semibold">
                        + add hours
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-3 text-[13px]">Closed</span>
                )}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-3 mt-4">
          <Num label="Meeting length" value={r.minutes} set={(n) => upd({ minutes: n ?? 30 })} opts={[[15, "15 min"], [30, "30 min"], [45, "45 min"], [60, "1 hour"], [90, "1.5 hours"]]} />
          <Num label="Gap between meetings" value={r.gap} set={(n) => upd({ gap: n ?? 0 })} opts={[[0, "None"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"]]} />
          <Num label="Earliest booking" value={r.noticeHours} set={(n) => upd({ noticeHours: n ?? 0 })} opts={[[1, "1 hour ahead"], [3, "3 hours ahead"], [12, "12 hours ahead"], [24, "1 day ahead"], [48, "2 days ahead"]]} />
          <Num label="Book up to" value={r.daysAhead} set={(n) => upd({ daysAhead: n ?? 30 })} opts={[[7, "7 days ahead"], [14, "14 days ahead"], [30, "30 days ahead"], [60, "60 days ahead"], [90, "90 days ahead"]]} />
          <Num label="Max meetings a day" value={r.maxPerDay} set={(n) => upd({ maxPerDay: n })} opts={[[null, "No limit"], [1, "1"], [2, "2"], [3, "3"], [4, "4"], [6, "6"], [8, "8"]]} />
        </div>
      </div>

      <div className="space-y-5">
        <div className="surface border rounded-2xl p-4">
          <h3 className="font-bold text-[15px] mb-2">Days off</h3>
          {r.daysOff.map((o, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 mb-2">
              <input type="date" value={o.from} onChange={(e) => upd({ daysOff: r.daysOff.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)) })} className={inp} />
              to
              <input type="date" value={o.to} onChange={(e) => upd({ daysOff: r.daysOff.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)) })} className={inp} />
              <input value={o.label} placeholder="e.g. Christmas break" onChange={(e) => upd({ daysOff: r.daysOff.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} className={`${inp} flex-1 min-w-[120px]`} />
              <button type="button" onClick={() => upd({ daysOff: r.daysOff.filter((_, j) => j !== i) })} className="text-[12.5px] text-[#b3261e]">
                remove
              </button>
            </div>
          ))}
          <button type="button" onClick={() => { const t = new Date().toISOString().slice(0, 10); upd({ daysOff: [...r.daysOff, { from: t, to: t, label: "" }] }); }} className="text-[13px] text-[var(--accent)] font-semibold">
            + block days
          </button>
        </div>

        <div className="surface border rounded-2xl p-4">
          <h3 className="font-bold text-[15px] mb-2">Extra one-off slots</h3>
          <p className="text-2 text-[12.5px] mb-2">Open a time outside your usual hours, e.g. a Sunday morning.</p>
          {r.extraSlots.map((x, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 mb-2">
              <input type="date" value={x.date} onChange={(e) => upd({ extraSlots: r.extraSlots.map((y, j) => (j === i ? { ...y, date: e.target.value } : y)) })} className={inp} />
              <input type="time" value={x.from} step={900} onChange={(e) => upd({ extraSlots: r.extraSlots.map((y, j) => (j === i ? { ...y, from: e.target.value } : y)) })} className={inp} />
              –
              <input type="time" value={x.to} step={900} onChange={(e) => upd({ extraSlots: r.extraSlots.map((y, j) => (j === i ? { ...y, to: e.target.value } : y)) })} className={inp} />
              <button type="button" onClick={() => upd({ extraSlots: r.extraSlots.filter((_, j) => j !== i) })} className="text-[12.5px] text-[#b3261e]">
                remove
              </button>
            </div>
          ))}
          <button type="button" onClick={() => upd({ extraSlots: [...r.extraSlots, { date: new Date().toISOString().slice(0, 10), from: "10:00", to: "12:00" }] })} className="text-[13px] text-[var(--accent)] font-semibold">
            + open an extra slot
          </button>
        </div>

        <div className="surface border rounded-2xl p-4">
          <h3 className="font-bold text-[15px] mb-2">Topics on the form</h3>
          <textarea value={topicsText} onChange={(e) => { setSaved(false); setTopicsText(e.target.value); }} rows={6} className="w-full rounded-md border surface-3 px-2.5 py-1.5 text-[16px] sm:text-[13.5px]" />
          <p className="text-2 text-[12px]">One per line.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={a.pending}
            onClick={() => a.run({ ...r, topics: topicsText.split("\n").map((t) => t.trim()).filter(Boolean) })}
            className="rounded-xl bg-[var(--accent)] text-white font-bold px-4 min-h-10 disabled:opacity-50"
          >
            {a.pending ? "Saving…" : "Save: website updates at once"}
          </button>
          {saved && <span className="text-[13px] text-[#1f7a4d] dark:text-[#5fd39a]">✓ Saved. The website now offers these times.</span>}
          {!connected && <span className="text-[13px] text-[#9a6a00]">Google Calendar isn&apos;t connected, so the website shows the request form.</span>}
        </div>
        {a.error && (
          <div className="text-[13px] text-[#b3261e]">
            <p>{a.error}</p>
            {Object.entries(a.fieldErrors).map(([k, v]) => (
              <p key={k}>• {k === "hours" ? "Weekly hours" : k === "daysOff" ? "Days off" : k === "extraSlots" ? "Extra slots" : k === "topics" ? "Topics" : k}: {(v as string[])[0]}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
