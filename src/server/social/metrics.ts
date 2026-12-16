import { and, eq, gte, isNotNull } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { db, withTenant } from "@/db";
import { socialPosts, tenants } from "@/db/schema";
import { getSecret } from "@/server/secrets";
import { GRAPH } from "./meta";

/**
 * Nightly: reach and engagement of each post published in the last 60 days (owner,
 * 2026-12-15), so the best time can be learned from the agency's own results.
 * Facebook and Instagram report these; LinkedIn does not share stats for personal-profile
 * posts with ordinary apps, so LinkedIn stays on its standard time.
 */
type FbPost = {
  insights?: { data?: { name: string; values?: { value: number }[] }[] };
  reactions?: { summary?: { total_count?: number } };
  comments?: { summary?: { total_count?: number } };
  shares?: { count?: number };
};

/**
 * Meta retired post_impressions_unique in late 2025 ("must be a valid insights metric",
 * seen 2026-12-16). Reach is now unique viewers; try that first, the old name as a
 * fallback, and never let a reach failure lose the likes, comments and shares.
 */
const FB_REACH = ["post_total_media_view_unique", "post_impressions_unique"];

type Insights = { data?: { name: string; values?: { value: number | Record<string, number> }[] }[]; error?: { message: string } };

async function fbMetric(id: string, metric: string, token: string) {
  const r = await fetch(`${GRAPH}/${id}/insights?metric=${metric}&access_token=${encodeURIComponent(token)}`);
  const j = (await r.json()) as Insights;
  if (j.error) return null;
  const v = j.data?.find((d) => d.name === metric)?.values?.[0]?.value;
  if (typeof v === "number") return v;
  if (v && typeof v === "object") return Object.values(v).reduce((a, n) => a + (Number(n) || 0), 0);
  return null;
}

/**
 * Insights only (2026-12-16): they need the stats permission the Page connection has.
 * Reading reactions/comments off the post itself needs pages_read_user_content, which
 * the connection was not granted, so engagement is reactions (by type, summed) from
 * insights. Comments and shares are not counted until that permission is added.
 */
async function facebook(id: string, token: string) {
  let reach: number | null = null;
  for (const m of FB_REACH) {
    reach = await fbMetric(id, m, token);
    if (reach != null) break;
  }
  const reactions = await fbMetric(id, "post_reactions_by_type_total", token);
  if (reach == null && reactions == null) throw new Error("Facebook returned no insights for this post.");
  return { reach, engagement: reactions ?? 0 };
}

async function instagram(id: string, token: string) {
  const r = await fetch(`${GRAPH}/${id}/insights?metric=reach,likes,comments,saved,shares&access_token=${encodeURIComponent(token)}`);
  const j = (await r.json()) as { data?: { name: string; values?: { value: number }[] }[]; error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  const v = (n: string) => j.data?.find((d) => d.name === n)?.values?.[0]?.value ?? 0;
  return { reach: j.data?.some((d) => d.name === "reach") ? v("reach") : null, engagement: v("likes") + v("comments") + v("saved") + v("shares") };
}

export async function collectSocialMetrics() {
  const ts = await db.select({ id: tenants.id }).from(tenants);
  let read = 0;
  let failed = 0;
  for (const t of ts) {
    const token = await getSecret(t.id, "META_PAGE_TOKEN");
    if (!token) continue;
    const posts = await withTenant(t.id, (tx) =>
      tx
        .select({ id: socialPosts.id, network: socialPosts.network, externalId: socialPosts.externalId })
        .from(socialPosts)
        .where(and(eq(socialPosts.status, "published"), isNotNull(socialPosts.externalId), gte(socialPosts.publishedAt, sql`now() - interval '60 days'`))),
    );
    for (const p of posts) {
      if (p.network !== "facebook" && p.network !== "instagram") continue;
      try {
        const m = p.network === "facebook" ? await facebook(p.externalId!, token) : await instagram(p.externalId!, token);
        await withTenant(t.id, (tx) =>
          tx.update(socialPosts).set({ reach: m.reach, engagement: m.engagement, metricsAt: new Date() }).where(eq(socialPosts.id, p.id)),
        );
        read++;
      } catch (e) {
        failed++;
        console.error(`[social] metrics ${p.network} ${p.id}:`, (e as Error).message);
      }
    }
  }
  return { read, failed };
}
