import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { DraftGroup, IdeaBox, type GroupView } from "@/components/social/social-ui";
import { Dot, NETS } from "@/components/social/nets";
import { contentPlan, socialHub } from "@/server/queries/social";
import { listingOptions } from "@/server/queries/pickers";
import { getSocialVisits } from "@/server/seo/ga4";
import { auth } from "@/auth";
import { metaPage } from "@/server/social/meta";
import { linkedinProfile } from "@/server/social/linkedin";
import { gbpProfile } from "@/server/social/gbp";
import { bestTimes, dueAt, MIN_POSTS } from "@/server/social/best-times";
import { WaitingList, type WaitingItem } from "@/components/social/waiting-list";

/**
 * Social Media (owner-approved preview, 2026-12-10). Ideas from Google searches and new
 * stock → AI writes a version for each network → the agent approves → it posts once the
 * network is connected. Rule 1 (§3): nothing here posts by itself. The blog lives under
 * SEO → Blog now.
 */
export const dynamic = "force-dynamic";

const TABS = [
  { k: "create", label: "Create & approve" },
  { k: "calendar", label: "Calendar" },
  { k: "insights", label: "Insights" },
] as const;

type Best = Awaited<ReturnType<typeof bestTimes>>;
const view = (g: Awaited<ReturnType<typeof socialHub>>["waiting"][number], best: Best): GroupView => ({
  groupId: g.groupId,
  idea: g.idea,
  style: g.style,
  approvedAt: g.approvedAt ? g.approvedAt.toISOString() : null,
  scheduledFor: g.scheduledFor ? g.scheduledFor.toISOString() : null,
  posts: g.posts.map((p) => ({ id: p.id, network: p.network, headline: p.headline, body: p.body, imageIdea: p.imageIdea, imageUrl: p.imageUrl, imageStatus: p.imageStatus, imageCredit: p.imageCredit, status: p.status, publishedUrl: p.publishedUrl, publishError: p.publishError, dueAt: p.approvedAt && p.status === "draft" ? dueAt(p.network, p.approvedAt, p.scheduledFor, best[p.network]?.hour).toISOString() : null, publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null })),
});

function Kpi({ label, value, note, hot }: { label: string; value: string | number; note?: string; hot?: boolean }) {
  return (
    <div className="rounded-2xl border bg-white dark:surface-2 p-4">
      <div className="text-3 text-[11px] uppercase tracking-[0.06em] font-medium">{label}</div>
      <div className={`text-[26px] font-semibold tabular mt-1 ${hot ? "text-[var(--accent)]" : ""}`}>{value}</div>
      {note && <div className="text-3 text-[11.5px]">{note}</div>}
    </div>
  );
}

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [{ tab = "create" }, hub, listingOpts, visits, plan] = await Promise.all([searchParams, socialHub(), listingOptions(), getSocialVisits(30), contentPlan()]);
  const tenantId = (await auth())?.user?.tenantId ?? "";
  const [mp, lp] = tenantId ? await Promise.all([metaPage(tenantId), linkedinProfile(tenantId)]) : [null, null];
  const gp = tenantId ? await gbpProfile(tenantId) : null;
  const best: Best = tenantId ? await bestTimes(tenantId) : {};
  // Every approved version not yet out, soonest first (Calendar tab, 2026-12-15).
  const all = [...hub.waiting, ...hub.approved, ...hub.published];
  const waitingOut: WaitingItem[] = all
    .flatMap((g) => g.posts.map((p) => ({ g, p })))
    .filter(({ p }) => p.approvedAt && (p.status === "draft" || p.status === "posting"))
    .map(({ g, p }) => ({
      id: p.id,
      network: p.network,
      title: p.headline || g.idea,
      due: dueAt(p.network, p.approvedAt!, p.scheduledFor, best[p.network]?.hour).toISOString(),
      picked: !!p.scheduledFor,
      imageReady: p.imageStatus !== "designing",
      status: p.status,
      error: p.publishError,
    }))
    .sort((a, b) => a.due.localeCompare(b.due));
  const postedRecent = all
    .flatMap((g) => g.posts.map((p) => ({ g, p })))
    .filter(({ p }) => p.status === "published" && p.publishedAt && p.publishedAt.getTime() > Date.now() - 7 * 864e5)
    .map(({ g, p }) => ({ id: p.id, network: p.network, title: p.headline || g.idea, at: p.publishedAt!, url: p.publishedUrl }));
  const linked: Record<string, string | null> = {
    facebook: mp?.pageName ?? null,
    instagram: mp?.igUsername ? "@" + mp.igUsername : mp?.igId ? "connected" : null,
    linkedin: lp && new Date(lp.expiresAt).getTime() > Date.now() ? lp.name : null,
    google_business: gp?.title ?? null,
  };
  const socialUsers = visits?.reduce((s, v) => s + v.users, 0) ?? null;
  const prevUsers = visits?.reduce((s, v) => s + v.prevUsers, 0) ?? null;
  const trend = socialUsers != null && prevUsers ? Math.round(((socialUsers - prevUsers) / prevUsers) * 100) : null;

  return (
    <>
      <PageHeader
        title="Social Media"
        subtitle="Your idea, or one picked from Google trends and new stock → AI writes a version for each network → you approve → it posts. Nothing goes out without your OK."
      />

      <div className="flex flex-wrap gap-2 mb-4">
        {NETS.map((n) => (
          <Link key={n.k} href="/settings?tab=connections" className="inline-flex items-center gap-2 rounded-xl border bg-white dark:surface-2 px-3 py-2 text-[13px]">
            <Dot net={n.k} />
            {n.label}
            {linked[n.k] ? <span className="text-[11.5px] font-bold text-[#15803d]">● {linked[n.k]}</span> : <span className="text-[11.5px] font-bold text-[#b45309]">● not connected yet</span>}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Kpi label="Site visits from social · 30 days" value={socialUsers ?? "—"} note={socialUsers == null ? "Google Analytics unavailable" : trend != null ? `${trend >= 0 ? "▲" : "▼"} ${Math.abs(trend)}% on the 30 days before` : "Australian visitors"} />
        <Kpi label="Waiting for your OK" value={hub.waiting.length} note="ideas" hot={hub.waiting.length > 0} />
        <Link href="/content?tab=calendar" className="contents">
          <Kpi
            label="Waiting to go out"
            value={waitingOut.length}
            note={waitingOut[0] ? `next: ${new Date(waitingOut[0].due).toLocaleString("en-AU", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Adelaide" })} · see Calendar` : "nothing scheduled"}
          />
        </Link>
        <Kpi label="Posted" value={hub.published.length} note="all time" />
      </div>

      <nav aria-label="Social" className="flex gap-1.5 mb-4 overflow-x-auto">
        {TABS.map((t) => (
          <Link
            key={t.k}
            href={t.k === "create" ? "/content" : `/content?tab=${t.k}`}
            aria-current={tab === t.k ? "page" : undefined}
            className={`rounded-full border px-4 py-2 text-[13.5px] font-semibold whitespace-nowrap ${tab === t.k ? "bg-[#14213d] text-white border-[#14213d]" : "bg-white dark:surface-2"}`}
          >
            {t.label}
            {t.k === "create" && hub.waiting.length > 0 && <span className="ml-1.5 rounded-full bg-[var(--accent)] text-white px-1.5 text-[11px]">{hub.waiting.length}</span>}
          </Link>
        ))}
      </nav>

      {tab === "create" && (
        <>
          <IdeaBox ideas={hub.ideas} plan={plan} listings={listingOpts} />
          <h2 className="text-[17px] font-bold mb-3">✍️ Waiting for your OK</h2>
          {hub.waiting.length ? hub.waiting.map((g) => <DraftGroup key={g.groupId} g={view(g, best)} />) : (
            <p className="text-2 text-[14px] mb-6 rounded-2xl border border-dashed p-6 text-center">Nothing waiting. Write an idea above, or tap one of this week&apos;s ideas.</p>
          )}
          {hub.approved.length > 0 && (
            <>
              <h2 className="text-[17px] font-bold mb-3 mt-6">✓ Approved</h2>
              <p className="text-2 text-[13px] mb-3">
                Each version shows when it goes out. Post now, change the time or take one back in <Link href="/content?tab=calendar" className="font-semibold text-[var(--accent)]">Calendar</Link>.
              </p>
              {hub.approved.map((g) => <DraftGroup key={g.groupId} g={view(g, best)} />)}
            </>
          )}
        </>
      )}

      {tab === "calendar" && (
        <>
          <WaitingList items={waitingOut} />
          <div className="rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5">
            <p className="text-[16px] font-bold mb-1">📅 Calendar</p>
            <p className="text-2 text-[12.5px] mb-4">Every post at the time it really goes out. Upcoming in network colours, posted in green.</p>
            <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
              {Array.from({ length: 21 }, (_, i) => {
                const d = new Date(Date.now() + (i - 7) * 864e5);
                const key = d.toLocaleDateString("en-CA", { timeZone: "Australia/Adelaide" });
                const dayOf = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: "Australia/Adelaide" });
                const time = (x: Date) => x.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: "Australia/Adelaide" });
                const done = postedRecent.filter((x) => dayOf(x.at) === key);
                const due = waitingOut.filter((x) => dayOf(new Date(x.due)) === key);
                const today = i === 7;
                return (
                  <div key={key} className={`rounded-xl surface-3 min-h-[92px] p-2 text-[11.5px] ${today ? "ring-2 ring-[#0034C8]" : ""} ${i < 7 && !done.length ? "opacity-60" : ""}`}>
                    <b className="block text-[12px]">
                      {d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "Australia/Adelaide" })}
                      {today ? " · today" : ""}
                    </b>
                    {done.map((x) => (
                      <a key={x.id} href={x.url ?? undefined} target="_blank" rel="noreferrer" title={x.title} className="block mt-1 truncate rounded-md bg-[#15803d] text-white px-1.5 py-0.5 font-semibold">
                        ✓ {NETS.find((n) => n.k === x.network)?.label} {time(x.at)}
                      </a>
                    ))}
                    {due.map((x) => (
                      <span key={x.id} title={x.title} className="block mt-1 truncate rounded-md text-white px-1.5 py-0.5 font-semibold" style={{ background: NETS.find((n) => n.k === x.network)?.color ?? "#14213d" }}>
                        🕒 {NETS.find((n) => n.k === x.network)?.label} {time(new Date(x.due))}
                      </span>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      {tab === "insights" && (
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
      )}

      {tab === "insights" && (
        <div className="rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5">
          <p className="text-[16px] font-bold mb-1">All networks · last 30 days</p>
          <p className="text-2 text-[12.5px] mb-4">Site visits come from Google Analytics now. Followers, reach and engagement fill in once each network is connected.</p>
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
                  return (
                    <tr key={n.k} className="border-t">
                      <td className="py-2.5 pr-3 font-semibold"><span className="inline-flex items-center gap-2"><Dot net={n.k} />{n.label}</span></td>
                      <td className="py-2.5 pr-3 text-3">connect</td>
                      <td className="py-2.5 pr-3 text-3">connect</td>
                      <td className="py-2.5 pr-3 text-3">connect</td>
                      <td className="py-2.5 pr-3 tabular font-semibold">{v ? v.users : "—"}</td>
                      <td className="py-2.5 tabular text-2">{v ? `${v.prevUsers}` : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
