import { Dot, NETS } from "@/components/social/nets";
import { MIN_POSTS, type bestTimes } from "@/server/social/best-times";
import type { getSocialVisits } from "@/server/seo/ga4";
import type { NetStat } from "@/server/social/network-stats";

/**
 * Social insights: best posting times and the 30-day network table. Shown on
 * Content → Insights and on Insights → Social (owner, 2026-12-16), so both stay the same.
 */
type Best = Awaited<ReturnType<typeof bestTimes>>;
type Visits = Awaited<ReturnType<typeof getSocialVisits>>;

const num = (v: number | null) => (v == null ? "—" : v.toLocaleString("en-AU"));

export function SocialInsights({ best, linked, visits, stats }: { best: Best; linked: Record<string, string | null>; visits: Visits; stats: Record<string, NetStat> }) {
  return (
    <>
        <div className="rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5 mb-4">
          <p className="text-[16px] font-bold mb-1">⏰ Your best times</p>
          <p className="text-2 text-[12.5px] mb-3">
            Learned from how your own posts do (reach and engagement by hour), read each night. Until a network has {MIN_POSTS} measured posts, the standard time is used, and it says so.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px] min-w-[620px]">
              <thead>
                <tr className="text-left text-3 text-[11px] uppercase tracking-wide">
                  <th className="py-2 pr-3">Network</th><th className="py-2 pr-3">Best time now</th><th className="py-2 pr-3">Based on</th><th className="py-2">Hours (darker = better for you)</th>
                </tr>
              </thead>
              <tbody>
                {NETS.map((n) => {
                  const b = best[n.k];
                  const hr = b ? new Date(2000, 0, 1, b.hour).toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" }) : "—";
                  return (
                    <tr key={n.k} className="border-t align-top">
                      <td className="py-2.5 pr-3 font-semibold"><span className="inline-flex items-center gap-2"><Dot net={n.k} />{n.label}</span></td>
                      <td className="py-2.5 pr-3 font-bold">{hr}{n.k === "linkedin" ? " weekdays" : ""}</td>
                      <td className="py-2.5 pr-3">
                        {n.k === "google_business" && !linked.google_business ? (
                          <span className="rounded-full surface-3 text-2 text-[11.5px] font-bold px-2 py-0.5">Not connected yet</span>
                        ) : b?.source === "yours" ? (
                          <span className="rounded-full bg-[#ecfdf3] text-[#15803d] text-[11.5px] font-bold px-2 py-0.5">From your data · {b.posts} posts{b.lift ? ` · ${b.lift}× the average` : ""}</span>
                        ) : (
                          <span className="rounded-full bg-[#fff7ed] text-[#c2410c] text-[11.5px] font-bold px-2 py-0.5">
                            Standard · learning ({Math.min(b?.posts ?? 0, MIN_POSTS)} of {MIN_POSTS} posts)
                          </span>
                        )}
                        {n.k === "linkedin" && <div className="text-3 text-[11px] mt-1">LinkedIn doesn&apos;t share stats for personal-profile posts, so it stays on the standard time.</div>}
                        {n.k === "instagram" && <div className="text-3 text-[11px] mt-1">Instagram&apos;s follower online hours unlock at 100 followers.</div>}
                      </td>
                      <td className="py-2.5">
                        {b?.heat.length ? (
                          <div className="flex gap-[2px]">
                            {b.heat.map((v, h) => (
                              <span key={h} title={`${h}:00`} className="w-[11px] h-[18px] rounded-[3px]" style={{ background: `rgba(0,52,200,${0.06 + v * 0.9})` }} />
                            ))}
                          </div>
                        ) : (
                          <span className="text-3 text-[12px]">Fills in as your posts collect numbers</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5">
          <p className="text-[16px] font-bold mb-1">All networks · last 30 days</p>
          <p className="text-2 text-[12.5px] mb-4">Followers are live from each network. Reach (people who saw your posts) and engagement (likes, comments, shares, saves) add up the posts published in the last 30 days, refreshed every night. Site visits come from Google Analytics.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-[13.5px] min-w-[560px]">
              <thead>
                <tr className="text-left text-3 text-[11px] uppercase tracking-wide">
                  <th className="py-2 pr-3">Network</th><th className="py-2 pr-3">Followers</th><th className="py-2 pr-3">Reach</th><th className="py-2 pr-3">Engagement</th><th className="py-2 pr-3">Site visits</th><th className="py-2">vs 30 days before</th>
                </tr>
              </thead>
              <tbody>
                {NETS.map((n) => {
                  const v = visits?.find((x) => x.network === n.k);
                  const st = stats[n.k];
                  return (
                    <tr key={n.k} className="border-t">
                      <td className="py-2.5 pr-3 font-semibold">
                        <span className="inline-flex items-center gap-2"><Dot net={n.k} />{n.label}</span>
                        {st?.note && <div className="text-3 text-[11px] font-normal mt-0.5">{st.note}</div>}
                        {!st?.note && st && <div className="text-3 text-[11px] font-normal mt-0.5">{st.posts} post{st.posts === 1 ? "" : "s"}</div>}
                      </td>
                      <td className="py-2.5 pr-3 tabular font-semibold">{num(st?.followers ?? null)}</td>
                      <td className="py-2.5 pr-3 tabular">{num(st?.reach ?? null)}</td>
                      <td className="py-2.5 pr-3 tabular">{num(st?.engagement ?? null)}</td>
                      <td className="py-2.5 pr-3 tabular font-semibold">{v ? v.users : "—"}</td>
                      <td className="py-2.5 tabular text-2">{v ? `${v.prevUsers}` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
    </>
  );
}
