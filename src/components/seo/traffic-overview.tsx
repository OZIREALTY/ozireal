import Link from "next/link";
import type { Ga4Overview } from "@/server/seo/ga4";

/**
 * Real visitors (GA4) beside Google search (Search Console) on the SEO page (owner,
 * 2026-12-09, approved preview). Server-rendered; the range is a link (?range=7|28|90).
 */
const RANGES = [
  { d: 7, label: "7 days" },
  { d: 28, label: "28 days" },
  { d: 90, label: "3 months" },
];
const COLOURS: Record<string, string> = {
  "Organic Search": "#1d7a46",
  Direct: "#555e6e",
  "AI Assistant": "#7b1fa2",
  "Organic Social": "#0033cc",
  "Paid Social": "#0033cc",
  Email: "#D84315",
  Referral: "#f5a623",
};
const LABELS: Record<string, string> = {
  "Organic Search": "Google search",
  "AI Assistant": "ChatGPT / AI",
  "Organic Social": "Facebook / Instagram",
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const n = (x: number) => x.toLocaleString("en-AU");

function Change({ now, before, points }: { now: number; before: number; points?: boolean }) {
  if (!before) return null;
  const diff = points ? Math.round((now - before) * 100) : now / before;
  const up = points ? diff >= 0 : diff >= 1;
  const text = points ? `${diff >= 0 ? "+" : ""}${diff} pts` : diff >= 1.95 ? `${diff.toFixed(1)}×` : `${Math.round((diff - 1) * 100)}%`;
  return <span className={`text-[12px] font-bold ${up ? "text-[#1d7a46]" : "text-[#b02f2f]"}`}>{up ? "▲" : "▼"} {text.replace("-", "")}</span>;
}

function Chart({ daily }: { daily: Ga4Overview["daily"] }) {
  if (daily.length < 2) return <p className="text-3 text-[13px]">Not enough days yet.</p>;
  const W = 300, H = 70;
  const mu = Math.max(1, ...daily.map((d) => d.users));
  const mi = Math.max(1, ...daily.map((d) => d.impressions));
  const line = (v: (d: Ga4Overview["daily"][number]) => number, max: number) =>
    daily.map((d, i) => `${((i / (daily.length - 1)) * W).toFixed(1)},${(H - 4 - (v(d) / max) * (H - 10)).toFixed(1)}`).join(" ");
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height="90" preserveAspectRatio="none" aria-label="Visitors and Google impressions by day">
        <polyline fill="none" stroke="#D84315" strokeWidth="1.8" strokeDasharray="4 3" points={line((d) => d.impressions, mi)} vectorEffect="non-scaling-stroke" />
        <polyline fill="none" stroke="#0033cc" strokeWidth="2.5" points={line((d) => d.users, mu)} vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex gap-4 text-[11.5px] text-2 mt-1">
        <span><b className="text-[#0033cc]">━</b> Real visitors (peak {mu})</span>
        <span><b className="text-[#D84315]">┅</b> Google impressions (peak {n(mi)})</span>
      </div>
    </>
  );
}

export function TrafficOverview({ data, days }: { data: Ga4Overview | null; days: number }) {
  const box = "rounded-xl border surface-1 bg-white dark:bg-transparent p-3.5";
  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {RANGES.map((r) => (
          <Link
            key={r.d}
            href={`/seo?range=${r.d}`}
            className={`text-[12.5px] rounded-full px-3 py-1 border ${r.d === days ? "bg-[#0b1a33] text-white border-[#0b1a33]" : "surface-1"}`}
          >
            {r.label}
          </Link>
        ))}
        <span className="text-3 text-[11.5px] ml-auto">Google Analytics + Search Console · read only</span>
      </div>

      {!data ? (
        <p className={`${box} text-[13px] text-2`}>Google Analytics could not be read just now. Search Console figures below are unaffected.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-3">
            <div className={box}>
              <div className="text-3 text-[11px] uppercase tracking-[0.05em] font-bold">Real visitors</div>
              <div className="text-[24px] font-bold tabular">{n(data.real.users)}</div>
              <Change now={data.real.users} before={data.real.prevUsers} />
              <div className="text-3 text-[11.5px]">Australia, bots removed</div>
            </div>
            <div className={box}>
              <div className="text-3 text-[11px] uppercase tracking-[0.05em] font-bold">Engaged</div>
              <div className="text-[24px] font-bold tabular">{pct(data.real.engaged)}</div>
              <Change now={data.real.engaged} before={data.real.prevEngaged} points />
              <div className="text-3 text-[11.5px]">stayed 10s+ or clicked</div>
            </div>
            <div className={box}>
              <div className="text-3 text-[11px] uppercase tracking-[0.05em] font-bold">Google clicks</div>
              <div className="text-[24px] font-bold tabular">{n(data.google.clicks)}</div>
              <div className="text-3 text-[11.5px]">impressions {n(data.google.impressions)}</div>
            </div>
            <div className={box}>
              <div className="text-3 text-[11px] uppercase tracking-[0.05em] font-bold">Avg Google position</div>
              <div className="text-[24px] font-bold tabular">{data.google.position ? data.google.position.toFixed(0) : "—"}</div>
              <div className="text-3 text-[11.5px]">{data.google.position ? `page ${Math.ceil(data.google.position / 10)} · goal: top 10` : "no data yet"}</div>
            </div>
          </div>

          {data.bots.users > 0 && (
            <p className="flex items-start gap-2 rounded-xl border border-[#f3dcae] bg-[#fff8ec] dark:bg-[#3a2f12] px-3 py-2.5 text-[12.5px] mb-3">
              <span aria-hidden="true">🛡️</span>
              <span>
                <b>{n(data.bots.users)} bot visits filtered out</b> ({data.bots.countries.join(", ")}, under 20% engaged). GA4&apos;s emails
                count them; they are not buyers.
              </span>
            </p>
          )}

          <div className="grid lg:grid-cols-[1.2fr_1fr] gap-3 mb-3">
            <div className={box}>
              <p className="font-bold text-[14px] mb-2">Visitors and Google, day by day</p>
              <Chart daily={data.daily} />
            </div>
            <div className={box}>
              <p className="font-bold text-[14px] mb-2">Where Australians come from</p>
              {data.channels.map((c) => {
                const max = Math.max(1, ...data.channels.map((x) => x.users));
                return (
                  <div key={c.name} className="flex items-center gap-2 text-[13px] my-1.5">
                    <span className="w-[130px] shrink-0 truncate">{LABELS[c.name] ?? c.name}</span>
                    <span className="flex-1 h-2.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                      <i className="block h-full rounded-full" style={{ width: `${(c.users / max) * 100}%`, background: COLOURS[c.name] ?? "#889" }} />
                    </span>
                    <b className="w-9 text-right tabular">{c.users}</b>
                    <span className="w-[64px] text-right text-3 text-[11.5px]">{pct(c.engaged)} eng.</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid lg:grid-cols-[1.2fr_1fr] gap-3">
            <div className={`${box} overflow-x-auto`}>
              <p className="font-bold text-[14px] mb-2">Top pages</p>
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="text-3 text-[11px] uppercase text-left">
                    <th className="py-1 font-semibold">Page</th>
                    <th className="py-1 font-semibold text-right">Visitors</th>
                    <th className="py-1 font-semibold text-right">Engaged</th>
                    <th className="py-1 font-semibold text-right hidden sm:table-cell">Google pos.</th>
                    <th className="py-1 font-semibold text-right hidden sm:table-cell">Seen in Google</th>
                  </tr>
                </thead>
                <tbody>
                  {data.pages.map((p) => (
                    <tr key={p.path} className="border-t">
                      <td className="py-1.5 pr-2 max-w-[220px] truncate">
                        <a href={`https://www.ozirealty.com.au${p.path}`} target="_blank" rel="noopener" className="hover:underline">{p.path === "/" ? "/ Home" : p.path}</a>
                      </td>
                      <td className="py-1.5 text-right tabular">{p.users}</td>
                      <td className="py-1.5 text-right">
                        <span className={`text-[11px] font-bold rounded-full px-1.5 py-0.5 ${p.engaged >= 0.55 ? "bg-[#d6f5e1] text-[#13653f]" : p.engaged >= 0.45 ? "bg-[#fff3d6] text-[#8a5a00]" : "bg-[#fde8e1] text-[#B23A12]"}`}>{pct(p.engaged)}</span>
                      </td>
                      <td className="py-1.5 text-right tabular hidden sm:table-cell">{p.position ? p.position.toFixed(0) : "—"}</td>
                      <td className="py-1.5 text-right tabular hidden sm:table-cell">{p.impressions ? n(p.impressions) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={box}>
              <p className="font-bold text-[14px] mb-1">What to do next</p>
              {data.todo.length ? (
                <ul>
                  {data.todo.map((t) => (
                    <li key={t.title} className="flex gap-2.5 py-2 border-t first:border-t-0 text-[13px]">
                      <span aria-hidden="true">{t.icon}</span>
                      <span>
                        <b className="block">{t.title}</b>
                        <span className="text-2">{t.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-3 text-[13px]">Nothing stands out this period.</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
