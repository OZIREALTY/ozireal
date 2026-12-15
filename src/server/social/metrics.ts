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

async function facebook(id: string, token: string) {
  const fields = "insights.metric(post_impressions_unique),reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares";
  const r = await fetch(`${GRAPH}/${id}?fields=${fields}&access_token=${encodeURIComponent(token)}`);
  const j = (await r.json()) as FbPost & { error?: { message: string } };
  if (j.error) throw new Error(j.error.message);
  const reach = j.insights?.data?.find((d) => d.name === "post_impressions_unique")?.values?.[0]?.value ?? null;
  const engagement = (j.reactions?.summary?.total_count ?? 0) + (j.comments?.summary?.total_count ?? 0) + (j.shares?.count ?? 0);
  return { reach, engagement };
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
