import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { query } from "@/db";
import { blogPosts, listings, properties, seoSearchDaily, socialPosts, suburbs } from "@/db/schema";

/**
 * The Social Media page (owner, 2026-12-10): ideas, drafts grouped by idea, the
 * calendar of approved posts. Ideas come from real data only: Google searches the site
 * nearly ranks for, and stock added recently.
 */
export type SocialIdea = { kind: "google" | "stock" | "engage"; title: string; why: string; prompt: string; listingId?: string };

export async function socialHub() {
  return query(async (tx) => {
    const posts = await tx
      .select({
        id: socialPosts.id,
        groupId: socialPosts.groupId,
        network: socialPosts.network,
        status: socialPosts.status,
        headline: socialPosts.headline,
        body: socialPosts.body,
        imageIdea: socialPosts.imageIdea,
        imageUrl: socialPosts.imageUrl,
        imageStatus: socialPosts.imageStatus,
        imageCredit: socialPosts.imageCredit,
        publishedUrl: socialPosts.publishedUrl,
        publishError: socialPosts.publishError,
        idea: socialPosts.idea,
        style: socialPosts.style,
        tone: socialPosts.tone,
        approvedAt: socialPosts.approvedAt,
        scheduledFor: socialPosts.scheduledFor,
        publishedAt: socialPosts.publishedAt,
        createdAt: socialPosts.createdAt,
        listingId: socialPosts.listingId,
      })
      .from(socialPosts)
      .where(and(isNotNull(socialPosts.groupId), inArray(socialPosts.status, ["draft", "posting", "published"])))
      .orderBy(desc(socialPosts.createdAt))
      .limit(200);

    type P = (typeof posts)[number];
    const groups = new Map<string, { groupId: string; idea: string; style: string | null; createdAt: Date; approvedAt: Date | null; scheduledFor: Date | null; published: boolean; posts: P[] }>();
    for (const p of posts) {
      const g = groups.get(p.groupId!) ?? { groupId: p.groupId!, idea: p.idea ?? "", style: p.style, createdAt: p.createdAt, approvedAt: p.approvedAt, scheduledFor: p.scheduledFor, published: p.status === "published", posts: [] };
      g.posts.push(p);
      // Approved only while every unposted version is approved.
      if (p.status === "draft" && !p.approvedAt) g.approvedAt = null;
      // An idea counts as posted only when every version is out.
      g.published = g.posts.every((x) => x.status === "published");
      groups.set(p.groupId!, g);
    }
    const order = ["instagram", "facebook", "linkedin", "google_business"];
    for (const g of groups.values()) g.posts.sort((a, b) => order.indexOf(a.network) - order.indexOf(b.network));
    const all = [...groups.values()];

    // Ideas from Google: searches seen often where the site sits just off page 1.
    const since = sql`current_date - 28`;
    const near = await tx
      .select({
        q: seoSearchDaily.query,
        impressions: sql<number>`sum(${seoSearchDaily.impressions})::int`,
        position: sql<number>`round((sum(${seoSearchDaily.position} * ${seoSearchDaily.impressions}) / nullif(sum(${seoSearchDaily.impressions}), 0))::numeric, 1)::float`,
      })
      .from(seoSearchDaily)
      .where(gte(seoSearchDaily.day, since))
      .groupBy(seoSearchDaily.query)
      .having(sql`sum(${seoSearchDaily.impressions}) >= 5 and sum(${seoSearchDaily.position} * ${seoSearchDaily.impressions}) / nullif(sum(${seoSearchDaily.impressions}), 0) between 4 and 40`)
      .orderBy(sql`sum(${seoSearchDaily.impressions}) desc`)
      .limit(3);

    const fresh = await tx
      .select({
        id: listings.id,
        name: sql<string>`coalesce(${listings.projectName}, ${suburbs.name}, 'New listing')`,
        suburb: suburbs.name,
        price: listings.priceDisplay,
        section: listings.websiteSection,
      })
      .from(listings)
      .innerJoin(properties, eq(properties.id, listings.propertyId))
      .leftJoin(suburbs, eq(suburbs.id, properties.suburbId))
      .where(and(inArray(listings.status, ["live", "draft", "under_offer"]), gte(listings.createdAt, sql`now() - interval '21 days'`)))
      .orderBy(desc(listings.createdAt))
      .limit(3);

    const ideas: SocialIdea[] = [
      ...near.map((n) => ({
        kind: "google" as const,
        title: `"${n.q}"`,
        why: `${n.impressions} Google searches in 28 days; you show at position ${n.position}.`,
        prompt: `A helpful post answering what people mean when they search "${n.q}", from an Adelaide agent's point of view.`,
      })),
      ...fresh.map((f) => ({
        kind: "stock" as const,
        title: f.name,
        why: `${f.section === "new_homes" ? "New Homes project" : "Listing"} added recently${f.price ? ` · ${f.price}` : ""}.`,
        prompt: `Promote ${f.name}${f.suburb ? ` in ${f.suburb}` : ""}.`,
        listingId: f.id,
      })),
      {
        kind: "engage",
        title: "Apartment or house?",
        why: "Polls get far more replies than listings, and every vote tells you what a follower wants.",
        prompt: "A poll asking followers: for the same budget, an apartment near the city or a house in the suburbs?",
      },
    ];

    return {
      waiting: all.filter((g) => !g.approvedAt && !g.published),
      approved: all.filter((g) => g.approvedAt && !g.published),
      published: all.filter((g) => g.published),
      ideas,
    };
  });
}
export type SocialHub = Awaited<ReturnType<typeof socialHub>>;

/** "/new-homes-adelaide" → "New homes adelaide" → nicer: Adelaide capitalised. */
export function pageTitle(path: string) {
  if (path === "/" || !path) return "Home page";
  const s = path.split("/").filter(Boolean).pop()!.replace(/-/g, " ");
  return (s.charAt(0).toUpperCase() + s.slice(1)).replace(/\badelaide\b/gi, "Adelaide").replace(/\bsa\b/g, "SA");
}

export type PlanItem = {
  kind: "blog" | "page" | "stock";
  title: string;
  url: string;
  views: number;
  clicks: number;
  position: number | null;
  search: string | null;
  why: string;
  score: number;
  sharedAt: string | null;
  listingId?: string;
  price?: string | null;
};

/**
 * Your content plan (owner, 2026-12-13): the agency's OWN articles, pages and new stock,
 * ranked by how much a social post could help. Google figures are the last 28 days from
 * Search Console; nothing is estimated. Pages already on page 1 (position ≤ 3) are left out.
 */
export async function contentPlan(): Promise<PlanItem[]> {
  return query(async (tx) => {
    const rows = await tx
      .select({
        path: sql<string>`regexp_replace(regexp_replace(${seoSearchDaily.page}, '^https?://[^/]+', ''), '^/post/', '/blog/')`,
        views: sql<number>`sum(${seoSearchDaily.impressions})::int`,
        clicks: sql<number>`sum(${seoSearchDaily.clicks})::int`,
        position: sql<number>`round((sum(${seoSearchDaily.position} * ${seoSearchDaily.impressions}) / nullif(sum(${seoSearchDaily.impressions}), 0))::numeric, 0)::float`,
        search: sql<string | null>`(array_agg(${seoSearchDaily.query} order by ${seoSearchDaily.impressions} desc))[1]`,
      })
      .from(seoSearchDaily)
      .where(gte(seoSearchDaily.day, sql`current_date - 28`))
      .groupBy(sql`1`)
      .having(sql`sum(${seoSearchDaily.impressions}) >= 30`)
      .orderBy(sql`2 desc`)
      .limit(40);

    const blogs = await tx.select({ slug: blogPosts.slug, title: blogPosts.title }).from(blogPosts);
    const blogTitle = new Map(blogs.map((b) => [`/blog/${b.slug}`, b.title]));

    const shared = await tx
      .select({ url: socialPosts.sourceUrl, at: sql<string>`max(${socialPosts.createdAt})::text` })
      .from(socialPosts)
      .where(and(isNotNull(socialPosts.sourceUrl), inArray(socialPosts.status, ["draft", "published"])))
      .groupBy(socialPosts.sourceUrl);
    const sharedAt = new Map(shared.map((s) => [s.url!, s.at]));

    const items: PlanItem[] = [];
    for (const r of rows) {
      const path = r.path.replace(/\/$/, "") || "/";
      if (r.position != null && r.position <= 3) continue;
      if (/^\/(api|media|_next|crm)/.test(path)) continue;
      const isBlog = path.startsWith("/blog/");
      const title = (isBlog && blogTitle.get(path)) || pageTitle(path);
      // Most to gain: many views, few clicks, not yet near the top.
      const ctr = r.views ? r.clicks / r.views : 0;
      const score = Math.round(r.views * (1 - Math.min(ctr * 10, 0.9)) * (r.position && r.position > 10 ? 1 : 0.6));
      items.push({
        kind: isBlog ? "blog" : "page",
        title,
        url: path,
        views: r.views,
        clicks: r.clicks,
        position: r.position,
        search: r.search,
        why:
          `Google showed it ${r.views.toLocaleString("en-AU")} times in 28 days` +
          (r.position ? `, at position ${r.position}` : "") +
          `, but only ${r.clicks} click${r.clicks === 1 ? "" : "s"}.` +
          (r.search ? ` People search "${r.search}".` : ""),
        score,
        sharedAt: sharedAt.get(path) ?? null,
      });
    }

    // New stock from the last 21 days, ranked in between.
    const fresh = await tx
      .select({
        id: listings.id,
        name: sql<string>`coalesce(${listings.projectName}, ${suburbs.name}, 'New listing')`,
        slug: listings.slug,
        section: listings.websiteSection,
        price: listings.priceDisplay,
        created: listings.createdAt,
      })
      .from(listings)
      .innerJoin(properties, eq(properties.id, listings.propertyId))
      .leftJoin(suburbs, eq(suburbs.id, properties.suburbId))
      .where(and(inArray(listings.status, ["live", "draft", "under_offer"]), gte(listings.createdAt, sql`now() - interval '21 days'`)))
      .orderBy(desc(listings.createdAt))
      .limit(4);
    const top = items.length ? Math.max(...items.map((i) => i.score)) : 100;
    for (const f of fresh) {
      const url = f.section === "new_homes" ? "/new-homes-adelaide" : `/property/${f.slug}`;
      const days = Math.max(0, Math.round((Date.now() - f.created.getTime()) / 86_400_000));
      items.push({
        kind: "stock",
        title: f.name,
        url,
        views: 0,
        clicks: 0,
        position: null,
        search: null,
        why: `${f.section === "new_homes" ? "New Homes project" : "Listing"} added ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}. New stock is your best post while it is fresh.`,
        score: Math.round(top * 0.6),
        sharedAt: null,
        listingId: f.id,
        price: f.price,
      });
    }
    // Stock is "shared" when a post was made about that listing.
    const stockShared = await tx
      .select({ id: socialPosts.listingId, at: sql<string>`max(${socialPosts.createdAt})::text` })
      .from(socialPosts)
      .where(and(isNotNull(socialPosts.listingId), inArray(socialPosts.status, ["draft", "published"])))
      .groupBy(socialPosts.listingId);
    const sMap = new Map(stockShared.map((s) => [s.id!, s.at]));
    for (const i of items) if (i.listingId) i.sharedAt = sMap.get(i.listingId) ?? null;

    return items.sort((a, b) => b.score - a.score).slice(0, 14);
  });
}
