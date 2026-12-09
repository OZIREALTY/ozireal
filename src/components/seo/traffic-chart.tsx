"use client";

import * as React from "react";

/**
 * "Visitors and Google" chart (owner, 2026-12-09, approved preview): period (7d / 28d /
 * 3m / 12m / custom), group by day / week / month, compare with the previous period,
 * metric toggles with a one-line ? hint each, axes, hover read-out, and Google's
 * not-yet-reported days shaded instead of dropping to zero. Data: two years of days.
 */
export type Day = { day: string; users: number; engaged: number; impressions: number | null; clicks: number | null };
type Key = "users" | "engaged" | "impressions" | "clicks";

export const METRIC_HINTS: Record<Key, string> = {
  users: "People from Australia who opened the site. Bots and overseas crawlers are left out.",
  engaged: "Visitors who stayed 10+ seconds, opened a second page, or clicked something. The ones really looking.",
  impressions: "How many times your pages appeared in Google results, even if nobody clicked. Shows Google is noticing you.",
  clicks: "How many times someone clicked your site in Google results. The goal: turn impressions into clicks.",
};
const METRICS: { k: Key; label: string; colour: string; right: boolean }[] = [
  { k: "users", label: "Real visitors", colour: "#0033cc", right: false },
  { k: "engaged", label: "Engaged visitors", colour: "#1d7a46", right: false },
  { k: "impressions", label: "Google impressions", colour: "#D84315", right: true },
  { k: "clicks", label: "Google clicks", colour: "#7b1fa2", right: true },
];
const PERIODS = [
  { v: "7", label: "7d" },
  { v: "28", label: "28d" },
  { v: "90", label: "3m" },
  { v: "365", label: "12m" },
  { v: "custom", label: "Custom" },
];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const span = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
const fmtDay = (s: string, o: Intl.DateTimeFormatOptions) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-AU", { ...o, timeZone: "UTC" });

export function Hint({ text }: { text: string }) {
  return (
    <span
      tabIndex={0}
      role="note"
      aria-label={text}
      onClick={(e) => e.stopPropagation()}
      className="group relative inline-grid place-items-center w-[15px] h-[15px] rounded-full bg-black/5 dark:bg-white/10 text-2 text-[10px] font-extrabold ml-1 cursor-help align-middle"
    >
      ?
      <span className="pointer-events-none hidden group-hover:block group-focus:block absolute z-30 bottom-5 left-1/2 -translate-x-1/2 w-[220px] rounded-lg bg-[#0b1a33] text-white text-[12px] font-medium leading-snug normal-case tracking-normal text-left px-2.5 py-2 shadow-lg">
        {text}
      </span>
    </span>
  );
}

type Point = { day: string; users: number; engaged: number; impressions: number | null; clicks: number | null };

function series(byDay: Map<string, Day>, from: string, to: string, group: "day" | "week" | "month"): Point[] {
  const out: Point[] = [];
  let cur: Point | null = null;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const r = byDay.get(d);
    const bucket = group === "day" ? d : group === "week" ? addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7)) : `${d.slice(0, 7)}-01`;
    if (!cur || cur.day !== (group === "day" ? d : bucket < from ? from : bucket)) {
      cur = { day: group === "day" ? d : bucket < from ? from : bucket, users: 0, engaged: 0, impressions: null, clicks: null };
      out.push(cur);
    }
    cur.users += r?.users ?? 0;
    cur.engaged += r?.engaged ?? 0;
    if (r?.impressions != null) cur.impressions = (cur.impressions ?? 0) + r.impressions;
    if (r?.clicks != null) cur.clicks = (cur.clicks ?? 0) + r.clicks;
    // A day Google has reported with no rows is a real zero, not "not reported".
    if (r && r.impressions === 0 && cur.impressions == null) cur.impressions = 0;
  }
  return out;
}

export function TrafficChart({ daily }: { daily: Day[] }) {
  const today = iso(new Date());
  const byDay = React.useMemo(() => new Map(daily.map((d) => [d.day, d])), [daily]);
  const gLast = React.useMemo(() => daily.filter((d) => d.impressions != null).map((d) => d.day).sort().pop() ?? "", [daily]);
  const [period, setPeriod] = React.useState("28");
  const [from, setFrom] = React.useState(addDays(today, -59));
  const [to, setTo] = React.useState(today);
  const [group, setGroup] = React.useState<"day" | "week" | "month">("day");
  const [compare, setCompare] = React.useState(false);
  const [on, setOn] = React.useState<Record<Key, boolean>>({ users: true, engaged: false, impressions: true, clicks: false });
  const [hover, setHover] = React.useState<number | null>(null);
  const ref = React.useRef<SVGSVGElement>(null);

  const [a, b] = period === "custom" ? [from <= to ? from : to, from <= to ? to : from] : [addDays(today, -(Number(period) - 1)), today];
  const len = span(a, b);
  const pts = series(byDay, a, b, group);
  const prev = series(byDay, addDays(a, -len), addDays(a, -1), group);
  const act = METRICS.filter((m) => on[m.k]);
  const left = act.filter((m) => !m.right), right = act.filter((m) => m.right);

  const W = 820, H = 230, L = 42, R = right.length ? 48 : 12, T = 10, B = 28;
  const val = (p: Point | undefined, k: Key) => (p ? p[k] : null);
  const max = (ms: typeof act) =>
    Math.max(1, ...pts.flatMap((p) => ms.map((m) => val(p, m.k) ?? 0)), ...(compare ? prev.flatMap((p) => ms.map((m) => val(p, m.k) ?? 0)) : []));
  const ml = max(left), mr = max(right);
  const x = (i: number) => L + (pts.length < 2 ? 0 : (i / (pts.length - 1)) * (W - L - R));
  const y = (v: number, m: number) => H - B - (v / m) * (H - B - T);
  const path = (arr: Point[], m: (typeof METRICS)[number]) => {
    let d = "", pen = false;
    arr.slice(0, pts.length).forEach((p, i) => {
      const v = val(p, m.k);
      if (v == null) return void (pen = false);
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(v, m.right ? mr : ml).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const total = (arr: Point[], k: Key) => arr.reduce((s, p) => s + (val(p, k) ?? 0), 0);
  const step = Math.max(1, Math.ceil(pts.length / 8));
  const lateFrom = right.length ? pts.findIndex((p) => p.day > gLast) : -1;
  const label = (s: string) => (group === "month" ? fmtDay(s, { month: "short", year: "2-digit" }) : fmtDay(s, { day: "numeric", month: "short" }));

  const move = (e: React.MouseEvent | React.TouchEvent) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || pts.length === 0) return;
    const cx = "touches" in e ? e.touches[0].clientX : e.clientX;
    const px = ((cx - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((px - L) / (W - L - R)) * (pts.length - 1)))));
  };
  const seg = "inline-flex rounded-lg border overflow-hidden text-[12.5px]";
  const segB = (onb: boolean) => `px-2.5 py-1.5 ${onb ? "bg-[#0b1a33] text-white" : "hover:bg-black/5"}`;
  const hp = hover != null ? pts[hover] : null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <p className="font-bold text-[14px] mr-auto">Visitors and Google</p>
        <span className={seg}>
          {PERIODS.map((p) => (
            <button key={p.v} type="button" className={segB(period === p.v)} onClick={() => setPeriod(p.v)}>{p.label}</button>
          ))}
        </span>
        <span className={seg}>
          {(["day", "week", "month"] as const).map((g) => (
            <button key={g} type="button" className={segB(group === g)} onClick={() => setGroup(g)}>{g[0].toUpperCase() + g.slice(1)}</button>
          ))}
        </span>
        <label className="text-[12.5px] inline-flex items-center gap-1.5">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} /> Compare with previous period
        </label>
      </div>
      {period === "custom" && (
        <div className="flex items-center gap-2 text-[12.5px] mb-2">
          <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="border rounded-md px-1.5 py-1 surface-2" />
          to
          <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="border rounded-md px-1.5 py-1 surface-2" />
        </div>
      )}
      <div className="flex flex-wrap gap-1.5 mb-2">
        {METRICS.map((m) => (
          <button
            key={m.k}
            type="button"
            onClick={() => setOn((s) => ({ ...s, [m.k]: !s[m.k] }))}
            className={`inline-flex items-center gap-1.5 rounded-full border-[1.5px] px-2.5 py-1 text-[12.5px] ${on[m.k] ? "" : "opacity-45"}`}
          >
            <i className="w-2.5 h-2.5 rounded-full" style={{ background: m.colour }} />
            {m.label}
            <Hint text={METRIC_HINTS[m.k]} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-5 text-[12.5px] text-2 mb-1">
        {act.map((m) => {
          const t = total(pts, m.k), pv = total(prev, m.k);
          const ch = compare && pv ? Math.round((t / pv - 1) * 100) : null;
          return (
            <span key={m.k}>
              <b className="block text-[16px]" style={{ color: m.colour }}>{t.toLocaleString("en-AU")}</b>
              {m.label}
              {ch != null && <span className={`ml-1 font-bold ${ch >= 0 ? "text-[#1d7a46]" : "text-[#b02f2f]"}`}>{ch >= 0 ? "▲" : "▼"}{Math.abs(ch)}%</span>}
            </span>
          );
        })}
      </div>
      <div className="relative">
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          className="touch-pan-y"
          onMouseMove={move}
          onTouchMove={move}
          onMouseLeave={() => setHover(null)}
          aria-label="Visitors and Google by date"
        >
          {[0, 1, 2, 3, 4].map((k) => {
            const yy = T + ((H - B - T) * k) / 4;
            return (
              <g key={k}>
                <line x1={L} x2={W - R} y1={yy} y2={yy} stroke="currentColor" strokeOpacity={0.08} />
                {left.length > 0 && <text x={L - 6} y={yy + 4} fontSize="10" textAnchor="end" fill="#0033cc">{Math.round(ml * (1 - k / 4))}</text>}
                {right.length > 0 && <text x={W - R + 6} y={yy + 4} fontSize="10" fill="#D84315">{Math.round(mr * (1 - k / 4)).toLocaleString("en-AU")}</text>}
              </g>
            );
          })}
          {pts.map((p, i) => (i % step === 0 ? <text key={p.day} x={x(i)} y={H - 8} fontSize="10" textAnchor="middle" fill="currentColor" fillOpacity={0.5}>{label(p.day)}</text> : null))}
          {lateFrom > 0 && (
            <g>
              <rect x={x(lateFrom) - 4} y={T} width={W - R - x(lateFrom) + 4} height={H - B - T} fill="currentColor" fillOpacity={0.04} />
              <text x={(x(lateFrom) + W - R) / 2} y={T + 14} fontSize="9.5" textAnchor="middle" fill="currentColor" fillOpacity={0.45}>Google: not reported yet</text>
            </g>
          )}
          {act.map((m) => (
            <g key={m.k}>
              {compare && <path d={path(prev, m)} fill="none" stroke={m.colour} strokeWidth={1.5} strokeDasharray="5 4" opacity={0.45} />}
              <path d={path(pts, m)} fill="none" stroke={m.colour} strokeWidth={m.right ? 2 : 2.5} />
            </g>
          ))}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="currentColor" strokeOpacity={0.25} />}
        </svg>
        {hp && (
          <div
            className="pointer-events-none absolute top-1 rounded-lg bg-[#0b1a33] text-white text-[12px] px-2.5 py-2 shadow-lg whitespace-nowrap"
            style={{ left: `min(calc(${(x(hover!) / W) * 100}% + 8px), calc(100% - 200px))` }}
          >
            <b>
              {fmtDay(hp.day, { weekday: group === "day" ? "short" : undefined, day: "numeric", month: "short", year: group === "month" ? "numeric" : undefined })}
              {group !== "day" ? ` (${group})` : ""}
            </b>
            {act.map((m) => {
              const v = val(hp, m.k), pv = compare ? val(prev[hover!], m.k) : undefined;
              return (
                <div key={m.k}>
                  <span style={{ color: m.colour }}>●</span> {m.label}: {v == null ? "not reported yet" : v.toLocaleString("en-AU")}
                  {compare && <span className="opacity-70"> (before: {pv == null ? "–" : pv.toLocaleString("en-AU")})</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <p className="text-3 text-[11.5px] mt-1">Google reports 2–3 days late; those days are shaded rather than shown as zero.</p>
    </div>
  );
}
