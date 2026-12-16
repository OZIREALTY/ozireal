import { and, eq, gte, sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { socialPosts } from "@/db/schema";
import { getSecret } from "@/server/secrets";
import { GRAPH, metaPage } from "./meta";

/**
 * Followers, reach and engagement per network for the insights table (owner, 2026-12-16).
 * Followers: read live from Facebook and Instagram (cached an hour). Reach and engagement:
 * totals over posts published in the window, from the nightly SocialMetrics job.
 * LinkedIn (personal profile) and Google Business do not share these with ordinary apps,
 * so they come back null with a reason rather than a made-up zero.
 */
export type NetStat = { followers: number | null; reach: number | null; engagement: number | null; posts: number; note: string | null };

async function graph<T>(path: string, token: string): Promise<T | null> {
  try {
    const r = await fetch(`${GRAPH}/${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`, { next: { revalidate: 3600 } });
    const j = (await r.json()) as T & { error?: unknown };
    return j.error ? null : j;
  } catch {
    return null;
  }
}

export async function networkStats(tenantId: string, days = 30): Promise<Record<string, NetStat>> {
  const [page, token, rows] = await Promise.all([
    metaPage(tenantId),
    getSecret(tenantId, "META_PAGE_TOKEN").catch(() => null),
    withTenant(tenantId, (tx) =>
      tx
        .select({
          network: socialPosts.network,
          posts: sql<number>`count(*)::int`,
          measured: sql<number>`count(${socialPosts.metricsAt})::int`,
          withReach: sql<number>`count(${socialPosts.reach})::int`,
          reach: sql<number>`coalesce(sum(${socialPosts.reach}), 0)::int`,
          engagement: sql<number>`coalesce(sum(case when ${socialPosts.metricsAt} is not null then ${socialPosts.engagement} end), 0)::int`,
        })
        .from(socialPosts)
        .where(and(eq(socialPosts.status, "published"), gte(socialPosts.publishedAt, sql`now() - make_interval(days => ${days})`)))
        .groupBy(socialPosts.network),
    ),
  ]);
  const byNet = new Map(rows.map((r) => [r.network as string, r]));
  const [fb, ig] = await Promise.all([
    page && token ? graph<{ followers_count?: number; fan_count?: number }>(`${page.pageId}?fields=followers_count,fan_count`, token) : null,
    page?.igId && token ? graph<{ followers_count?: number }>(`${page.igId}?fields=followers_count`, token) : null,
  ]);
  const posted = (n: string) => {
    const r = byNet.get(n);
    return { posts: r?.posts ?? 0, measured: r?.measured ?? 0, withReach: r?.withReach ?? 0, reach: r?.reach ?? 0, engagement: r?.engagement ?? 0 };
  };
  const meta = (n: "facebook" | "instagram", followers: number | null): NetStat => {
    const p = posted(n);
    return {
      followers,
      reach: p.withReach ? p.reach : null,
      engagement: p.measured ? p.engagement : null,
      posts: p.posts,
      note: !page ? "Not connected" : p.posts === 0 ? `No posts in the last ${days} days` : p.measured === 0 ? "Numbers arrive overnight" : null,
    };
  };
  return {
    facebook: meta("facebook", fb ? (fb.followers_count ?? fb.fan_count ?? null) : null),
    instagram: page?.igId ? meta("instagram", ig?.followers_count ?? null) : { followers: null, reach: null, engagement: null, posts: posted("instagram").posts, note: "Not connected" },
    linkedin: { followers: null, reach: null, engagement: null, posts: posted("linkedin").posts, note: "LinkedIn doesn't share personal-profile stats" },
    google_business: { followers: null, reach: null, engagement: null, posts: posted("google_business").posts, note: "Google doesn't share post stats here" },
  };
}
