import { InsightsTabs } from "@/components/shell/insights-tabs";
import { PageHeader } from "@/components/ui";
import { SocialInsights } from "@/components/social/social-insights";
import { networkStats } from "@/server/social/network-stats";
import { getSocialVisits } from "@/server/seo/ga4";
import { auth } from "@/auth";
import { metaPage } from "@/server/social/meta";
import { linkedinProfile } from "@/server/social/linkedin";
import { gbpProfile } from "@/server/social/gbp";
import { bestTimes } from "@/server/social/best-times";

/**
 * Insights → Social (owner, 2026-12-16): the social numbers only, beside the other
 * insights, without the posting tools. Same tables as Content → Insights.
 */
export const dynamic = "force-dynamic";

export default async function SocialInsightsPage() {
  const tenantId = (await auth())?.user?.tenantId ?? "";
  const [visits, mp, lp, gp, best] = await Promise.all([
    getSocialVisits(30),
    tenantId ? metaPage(tenantId) : null,
    tenantId ? linkedinProfile(tenantId) : null,
    tenantId ? gbpProfile(tenantId) : null,
    tenantId ? bestTimes(tenantId) : {},
  ]);
  const linked: Record<string, string | null> = {
    facebook: mp?.pageName ?? null,
    instagram: mp?.igUsername ? "@" + mp.igUsername : mp?.igId ? "connected" : null,
    linkedin: lp && new Date(lp.expiresAt).getTime() > Date.now() ? lp.name : null,
    google_business: gp?.title ?? null,
  };
  return (
    <>
      <InsightsTabs />
      <PageHeader title="Social" subtitle="Best posting times and how each network did over the last 30 days." />
      <SocialInsights best={best} linked={linked} visits={visits} stats={tenantId ? await networkStats(tenantId).catch(() => ({})) : {}} />
    </>
  );
}
