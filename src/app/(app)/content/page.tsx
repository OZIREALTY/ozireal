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

const view = (g: Awaited<ReturnType<typeof socialHub>>["waiting"][number]): GroupView => ({
  groupId: g.groupId,
  idea: g.idea,
  style: g.style,
  approvedAt: g.approvedAt ? g.approvedAt.toISOString() : null,
  scheduledFor: g.scheduledFor ? g.scheduledFor.toISOString() : null,
  posts: g.posts.map((p) => ({ id: p.id, network: p.network, headline: p.headline, body: p.body, imageIdea: p.imageIdea, imageUrl: p.imageUrl, imageStatus: p.imageStatus, imageCredit: p.imageCredit, status: p.status, publishedUrl: p.publishedUrl, publishError: p.publishError })),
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
  const linked: Record<string, string | null> = {
    facebook: mp?.pageName ?? null,
    instagram: mp?.igUsername ? "@" + mp.igUsername : mp?.igId ? "connected" : null,
    linkedin: lp && new Date(lp.expiresAt).getTime() > Date.now() ? lp.name : null,
    google_business: null,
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
        <Kpi label="Approved, ready to post" value={hub.approved.length} note="post when connected" />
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
          {hub.waiting.length ? hub.waiting.map((g) => <DraftGroup key={g.groupId} g={view(g)} />) : (
            <p className="text-2 text-[14px] mb-6 rounded-2xl border border-dashed p-6 text-center">Nothing waiting. Write an idea above, or tap one of this week&apos;s ideas.</p>
          )}
          {hub.approved.length > 0 && (
            <>
              <h2 className="text-[17px] font-bold mb-3 mt-6">✓ Approved, ready to post</h2>
              <p className="text-2 text-[13px] mb-3">These post automatically once the networks are connected in Settings → Connections.</p>
              {hub.approved.map((g) => <DraftGroup key={g.groupId} g={view(g)} />)}
            </>
          )}
        </>
      )}

      {tab === "calendar" && (
        <div className="rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5">
          <p className="text-[16px] font-bold mb-1">Next 14 days</p>
          <p className="text-2 text-[12.5px] mb-4">Approved posts by day. &quot;Best time&quot; posts go out when each network&apos;s audience is most active.</p>
          <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
            {Array.from({ length: 14 }, (_, i) => {
              const d = new Date(Date.now() + i * 864e5);
              const key = d.toLocaleDateString("en-CA", { timeZone: "Australia/Adelaide" });
              const items = hub.approved.filter((g) => g.scheduledFor && g.scheduledFor.toLocaleDateString("en-CA", { timeZone: "Australia/Adelaide" }) === key);
              return (
                <div key={key} className="rounded-xl surface-3 min-h-[86px] p-2 text-[11.5px]">
                  <b className="block text-[12px]">{d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "Australia/Adelaide" })}</b>
                  {items.map((g) => (
                    <span key={g.groupId} className="block mt-1 truncate rounded-md bg-[#14213d] text-white px-1.5 py-0.5" title={g.idea}>{g.idea}</span>
                  ))}
                </div>
              );
            })}
          </div>
          {hub.approved.some((g) => !g.scheduledFor) && (
            <p className="text-2 text-[12.5px] mt-4">Also approved for the best time: {hub.approved.filter((g) => !g.scheduledFor).map((g) => g.idea).join(" · ")}</p>
          )}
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
