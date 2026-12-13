import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { query } from "@/db";
import { listings, properties, seoSearchDaily, socialPosts, suburbs } from "@/db/schema";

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
      .where(and(isNotNull(socialPosts.groupId), inArray(socialPosts.status, ["draft", "published"])))
      .orderBy(desc(socialPosts.createdAt))
      .limit(200);

    type P = (typeof posts)[number];
    const groups = new Map<string, { groupId: string; idea: string; style: string | null; createdAt: Date; approvedAt: Date | null; scheduledFor: Date | null; published: boolean; posts: P[] }>();
    for (const p of posts) {
      const g = groups.get(p.groupId!) ?? { groupId: p.groupId!, idea: p.idea ?? "", style: p.style, createdAt: p.createdAt, approvedAt: p.approvedAt, scheduledFor: p.scheduledFor, published: p.status === "published", posts: [] };
      g.posts.push(p);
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
