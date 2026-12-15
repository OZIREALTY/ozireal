import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { listings, properties, suburbs, inspections, listingMedia } from "@/db/schema";
import { publicQuery } from "./tenant";

/**
 * What the public site is allowed to know about a listing.
 *
 * ## Rule 8, in one file
 *
 * `properties` carries `owner_contact_id`, `internal_notes` and
 * `internal_price_expectation`. One `select *` on a public route publishes a vendor's
 * price expectation and the identity of the owner. So nothing here selects a row: every
 * query names every column it returns, and `PUBLIC_LISTING_FIELDS` below is the
 * allow-list a test asserts against.
 *
 * Widening any of these is on §15's human-sign-off list. The test is what makes that
 * a conversation rather than a silent commit.
 *
 * ## The price is a string
 *
 * `price_display` is authored by the agent and rendered verbatim — under-quoting
 * provisions make the displayed wording a legal artefact. `search_price_min/max` exist
 * to drive filters and are **never returned to a page**. They are usable in a `where`
 * inside this file and nowhere else, which is why filtering lives here too.
 */

/** Every key a public listing projection may contain. Asserted by tests/public-boundary. */
export const PUBLIC_LISTING_FIELDS = [
  "id",
  "slug",
  "type",
  "status",
  "method",
  "priceDisplay",
  "resultDisplay",
  "headline",
  "copy",
  "address",
  "streetAddress",
  "suburb",
  "state",
  "postcode",
  "propertyType",
  "beds",
  "baths",
  "parking",
  "landSqm",
  "publishedAt",
  "soldAt",
  "coverPhoto",
] as const;

export type PublicListing = {
  id: string;
  slug: string;
  type: "sale" | "rent";
  status: string;
  method: string | null;
  priceDisplay: string | null;
  resultDisplay: string | null;
  headline: string | null;
  copy: string | null;
  /** "12 Powell Street, Norwood SA 5067" — for titles and cards. */
  address: string;
  /** "12 Powell Street" — schema.org streetAddress, and the card's first line. */
  streetAddress: string;
  suburb: string | null;
  state: string | null;
  postcode: string | null;
  propertyType: string;
  beds: number | null;
  baths: number | null;
  parking: number | null;
  landSqm: number | null;
  publishedAt: Date | null;
  soldAt: Date | null;
  /**
   * The main photo's storage key (listing_media, first kind='photo' by sort order), or
   * null. Added 2026-10-26 with listing photo uploads: a photo the agent uploaded to the
   * listing is published with it by design. Served at /media/<key>.
   */
  coverPhoto: string | null;
};

/**
 * On the market. `under_offer` is included on purpose — the property is still being
 * advertised and the badge says so; removing it would make a listing vanish at the most
 * interesting moment of its campaign.
 */
const ON_MARKET = ["live", "under_offer"] as const;
/**
 * The For Sale / For Rent, All Listings, home and suburb pages show advertised listings
 * only; a New Homes listing appears on /new-homes-adelaide alone (0022).
 */
const ADVERTISED = eq(listings.websiteSection, "advertised");

/** The archive. Never deleted — §16 calls it the site's best organic asset. */
const SETTLED = ["sold", "leased"] as const;

const streetSql = sql<string>`
  trim(
    coalesce(${properties.unit} || '/', '') ||
    coalesce(${properties.streetNumber} || ' ', '') ||
    coalesce(${properties.street}, '')
  )`;

const addressSql = sql<string>`
  trim(
    coalesce(${properties.unit} || '/', '') ||
    coalesce(${properties.streetNumber} || ' ', '') ||
    coalesce(${properties.street}, '')
  )
  || coalesce(', ' || ${suburbs.name}, '')
  || coalesce(' ' || ${properties.state}, '')
  || coalesce(' ' || ${properties.postcode}, '')`;

/**
 * The projection, written once.
 *
 * Every public query selects exactly this. A second, slightly different select list is
 * how one page ends up returning a column the others do not — so there is only one.
 */
const publicSelect = {
  id: listings.id,
  slug: listings.slug,
  type: listings.listingType,
  status: listings.status,
  method: listings.method,
  priceDisplay: listings.priceDisplay,
  resultDisplay: listings.resultDisplay,
  headline: listings.publicHeadline,
  copy: listings.publicCopy,
  address: addressSql,
  streetAddress: streetSql,
  suburb: suburbs.name,
  state: properties.state,
  postcode: properties.postcode,
  propertyType: properties.propertyType,
  beds: properties.beds,
  baths: properties.baths,
  parking: properties.parking,
  landSqm: properties.landAreaSqm,
  publishedAt: listings.publishedAt,
  soldAt: listings.soldAt,
  coverPhoto: sql<string | null>`(
    select m.s3_key from listing_media m
    where m.listing_id = ${listings.id} and m.kind = 'photo'
    order by m.sort_order, m.created_at
    limit 1
  )`,
};

function base(tx: Parameters<Parameters<typeof publicQuery>[0]>[0]) {
  return tx
    .select(publicSelect)
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .leftJoin(suburbs, eq(suburbs.id, properties.suburbId));
}

/* ------------------------------------------------------------------ search */

export type ListingSearch = {
  listingType?: "sale" | "rent";
  suburbSlugs?: string[];
  priceMin?: number;
  priceMax?: number;
  bedsMin?: number;
  bathsMin?: number;
  parkingMin?: number;
  propertyTypes?: string[];
  /** 1-based. Pagination is real links, because a crawler cannot scroll. */
  page?: number;
  perPage?: number;
  sort?: "newest" | "price-asc" | "price-desc";
};

export type SearchResult = {
  results: PublicListing[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
};

const PER_PAGE = 12;

export async function searchListings(s: ListingSearch): Promise<SearchResult> {
  const page = Math.max(1, s.page ?? 1);
  const perPage = Math.min(48, Math.max(1, s.perPage ?? PER_PAGE));

  return publicQuery(async (tx) => {
    const where = [and(ADVERTISED, inArray(listings.status, [...ON_MARKET]))];

    if (s.listingType) where.push(eq(listings.listingType, s.listingType));

    /**
     * Price filtering reads the hidden numeric columns and — for a rental — `rent_pw`
     * instead. Matching a weekly rent against a sale price band is how a $550/wk rental
     * lands in a "$500,000 to $700,000" search, which happened in the matcher once
     * already.
     */
    if (s.priceMin !== undefined) {
      where.push(
        s.listingType === "rent"
          ? sql`coalesce(${listings.rentPw}, 0) >= ${s.priceMin}`
          : sql`coalesce(${listings.searchPriceMax}, ${listings.searchPriceMin}) >= ${s.priceMin}`,
      );
    }
    if (s.priceMax !== undefined) {
      where.push(
        s.listingType === "rent"
          ? sql`coalesce(${listings.rentPw}, 0) <= ${s.priceMax}`
          : sql`coalesce(${listings.searchPriceMin}, ${listings.searchPriceMax}) <= ${s.priceMax}`,
      );
    }

    if (s.bedsMin !== undefined) where.push(sql`${properties.beds} >= ${s.bedsMin}`);
    if (s.bathsMin !== undefined) where.push(sql`${properties.baths} >= ${s.bathsMin}`);
    if (s.parkingMin !== undefined) {
      where.push(sql`${properties.parking} >= ${s.parkingMin}`);
    }
    if (s.propertyTypes?.length) {
      where.push(inArray(properties.propertyType, s.propertyTypes as never[]));
    }
    if (s.suburbSlugs?.length) {
      where.push(inArray(sql`lower(${suburbs.name})`, s.suburbSlugs.map((x) => x.toLowerCase())));
    }

    const predicate = and(...where);

    const [count] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(listings)
      .innerJoin(properties, eq(properties.id, listings.propertyId))
      .leftJoin(suburbs, eq(suburbs.id, properties.suburbId))
      .where(predicate);

    const order =
      s.sort === "price-asc"
        ? sql`coalesce(${listings.searchPriceMin}, ${listings.rentPw}, 0) asc`
        : s.sort === "price-desc"
          ? sql`coalesce(${listings.searchPriceMin}, ${listings.rentPw}, 0) desc`
          : desc(listings.publishedAt);

    const results = await base(tx)
      .where(predicate)
      .orderBy(order, desc(listings.id))
      .limit(perPage)
      .offset((page - 1) * perPage);

    const total = count?.n ?? 0;
    return {
      results,
      total,
      page,
      perPage,
      totalPages: Math.max(1, Math.ceil(total / perPage)),
    };
  });
}

/* ------------------------------------------------------------- one listing */

/**
 * By slug. Returns settled listings too, so a sold campaign keeps its page — the URL was
 * shared and indexed, and a 404 throws that away. The page renders the result instead.
 */
export async function listingBySlug(slug: string): Promise<PublicListing | null> {
  return publicQuery(async (tx) => {
    const [row] = await base(tx)
      .where(
        and(
          eq(listings.slug, slug),
          and(ADVERTISED, inArray(listings.status, [...ON_MARKET, ...SETTLED])),
        ),
      )
      .limit(1);
    return row ?? null;
  });
}

/** Every slug the sitemap should carry, and what `generateStaticParams` builds. */
export async function publicListingSlugs(): Promise<
  { slug: string; type: "sale" | "rent"; updatedAt: Date | null }[]
> {
  return publicQuery((tx) =>
    tx
      .select({
        slug: listings.slug,
        type: listings.listingType,
        updatedAt: listings.updatedAt,
      })
      .from(listings)
      .where(and(ADVERTISED, inArray(listings.status, [...ON_MARKET, ...SETTLED])))
      .orderBy(desc(listings.updatedAt)),
  );
}

/* --------------------------------------------------------------- archive */

/**
 * The Sold page is parked until a listing advertised on the site has SOLD (owner,
 * 2026-12-09); a lease alone does not bring it back. New-home projects never count: they
 * show their SOLD stamp on the New Homes page instead.
 */
export async function hasAdvertisedSale(): Promise<boolean> {
  const rows = await publicQuery((tx) =>
    tx
      .select({ id: listings.id })
      .from(listings)
      .where(and(ADVERTISED, eq(listings.status, "sold")))
      .limit(1),
  ).catch(() => []);
  return rows.length > 0;
}

export async function soldAndLeased(limit = 60): Promise<PublicListing[]> {
  return publicQuery((tx) =>
    base(tx)
      .where(and(ADVERTISED, inArray(listings.status, [...SETTLED])))
      .orderBy(desc(listings.soldAt))
      .limit(limit),
  );
}

/* ----------------------------------------------------------- inspections */

export type PublicInspection = {
  id: string;
  startsAt: Date;
  minutes: number;
  kind: string;
};

/**
 * Open homes for one listing. Cancelled ones are excluded and past ones are not shown —
 * an inspection time that has been and gone reads as a live invitation.
 */
export async function inspectionsForListing(
  listingId: string,
): Promise<PublicInspection[]> {
  return publicQuery((tx) =>
    tx
      .select({
        id: inspections.id,
        startsAt: inspections.startsAt,
        minutes: inspections.minutes,
        kind: inspections.kind,
      })
      .from(inspections)
      .where(
        and(
          eq(inspections.listingId, listingId),
          eq(inspections.cancelled, false),
          sql`${inspections.startsAt} >= now()`,
        ),
      )
      .orderBy(inspections.startsAt),
  );
}

/**
 * Every photo and floor plan of one listing, in the agent's order (owner, 2026-12-15:
 * "all the images which are uploaded should be visible"). Named fields only: the storage
 * key and its alt text. Call it with the id of a listing listingBySlug already returned,
 * so only advertised listings ever show their pictures.
 */
export type PublicPhoto = { key: string; alt: string | null; kind: "photo" | "floorplan" };
export async function photosForListing(listingId: string): Promise<PublicPhoto[]> {
  const rows = await publicQuery((tx) =>
    tx
      .select({ key: listingMedia.s3Key, alt: listingMedia.altText, kind: listingMedia.kind })
      .from(listingMedia)
      .where(and(eq(listingMedia.listingId, listingId), inArray(listingMedia.kind, ["photo", "floorplan"])))
      .orderBy(sql`case when ${listingMedia.kind} = 'photo' then 0 else 1 end`, listingMedia.sortOrder, listingMedia.createdAt),
  );
  return rows as PublicPhoto[];
}

/* ------------------------------------------------------------- home page */

/** What is on the market right now, newest first. The home page strip. */
export async function onMarket(limit = 8): Promise<PublicListing[]> {
  return publicQuery((tx) =>
    base(tx)
      .where(and(ADVERTISED, inArray(listings.status, [...ON_MARKET])))
      .orderBy(desc(listings.publishedAt), desc(listings.id))
      .limit(limit),
  );
}

/** How many are actually available — the home page states it rather than implying. */
export async function onMarketCount(): Promise<number> {
  return publicQuery(async (tx) => {
    const [row] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(listings)
      .where(and(ADVERTISED, inArray(listings.status, [...ON_MARKET])));
    return row?.n ?? 0;
  });
}

/* --------------------------------------------------------------- suburbs */

/**
 * The suburb pages are assembled from our own listings only: what is advertised there
 * now and what has sold or leased. No medians or growth figures, because the agency has
 * no licensed data source and an invented statistic is a misleading representation.
 *
 * Returns the suburb name and counts of listings that are already public, so it adds no
 * field a public listing does not already show.
 */
export type PublicSuburb = { name: string; slug: string; onMarket: number; settled: number };

export const suburbSlug = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export async function suburbsWithListings(): Promise<PublicSuburb[]> {
  const rows = await publicQuery((tx) =>
    tx
      .select({
        name: suburbs.name,
        onMarket: sql<number>`(count(*) filter (where ${listings.status} in ('live', 'under_offer')))::int`,
        settled: sql<number>`(count(*) filter (where ${listings.status} in ('sold', 'leased')))::int`,
      })
      .from(listings)
      .innerJoin(properties, eq(properties.id, listings.propertyId))
      .innerJoin(suburbs, eq(suburbs.id, properties.suburbId))
      .where(and(ADVERTISED, inArray(listings.status, [...ON_MARKET, ...SETTLED])))
      .groupBy(suburbs.name)
      .orderBy(suburbs.name),
  );
  return rows.map((r) => ({ ...r, slug: suburbSlug(r.name) }));
}

/** Every public listing in one suburb, on the market first, then the archive. */
export async function listingsInSuburb(name: string): Promise<PublicListing[]> {
  return publicQuery((tx) =>
    base(tx)
      .where(
        and(eq(suburbs.name, name), and(ADVERTISED, inArray(listings.status, [...ON_MARKET, ...SETTLED]))),
      )
      .orderBy(
        sql`case when ${listings.status} in ('live', 'under_offer') then 0 else 1 end`,
        desc(listings.publishedAt),
      ),
  );
}

/* -------------------------------------------------------------- new homes */

/**
 * A New Homes listing, as a project card shows it (2026-11-05). Allow-listed like
 * everything here (rule 8): suburb only, never the street, the owner or anything
 * internal. The price is the authored wording; the numbers only drive the finder.
 */
export type PublicNewHomesProject = {
  id: string;
  projectName: string | null;
  suburb: string | null;
  area: string | null;
  ready: boolean;
  propertyType: string;
  priceDisplay: string | null;
  searchPriceMin: number | null;
  searchPriceMax: number | null;
  headline: string | null;
  copy: string | null;
  highlights: string[] | null;
  beds: number | null;
  baths: number | null;
  parking: number | null;
  landSqm: number | null;
  floorSqm: number | null;
  coverPhoto: string | null;
};

export async function newHomesProjects(): Promise<PublicNewHomesProject[]> {
  return publicQuery((tx) =>
    tx
      .select({
        id: listings.id,
        projectName: listings.projectName,
        suburb: suburbs.name,
        area: listings.projectArea,
        ready: listings.projectReady,
        propertyType: properties.propertyType,
        priceDisplay: listings.priceDisplay,
        searchPriceMin: listings.searchPriceMin,
        searchPriceMax: listings.searchPriceMax,
        headline: listings.publicHeadline,
        copy: listings.publicCopy,
        highlights: listings.highlights,
        beds: properties.beds,
        baths: properties.baths,
        parking: properties.parking,
        landSqm: properties.landAreaSqm,
        floorSqm: properties.floorAreaSqm,
        coverPhoto: publicSelect.coverPhoto,
      })
      .from(listings)
      .innerJoin(properties, eq(properties.id, listings.propertyId))
      .leftJoin(suburbs, eq(suburbs.id, properties.suburbId))
      .where(and(eq(listings.websiteSection, "new_homes"), inArray(listings.status, [...ON_MARKET])))
      .orderBy(desc(listings.publishedAt)),
  );
}
