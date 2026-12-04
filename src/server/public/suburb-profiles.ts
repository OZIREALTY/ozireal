import { asc, eq, inArray } from "drizzle-orm";
import { suburbProfiles } from "@/db/schema";
import { publicQuery } from "./tenant";

/**
 * Suburb guides, public read (rule 8). The profile is government open data only
 * (scripts/build-suburb-data.mjs), so the whole data object is public by nature; it is
 * still read through this one projection and typed field by field.
 */
export type SuburbData = {
  name: string;
  postcode: string;
  lat: number;
  lng: number;
  gpoKm: number;
  shape: [number, number][][];
  neighbours: string[];
  price: { council: string; quarter: string; sales: number | null; median: number | null; prevSales: number | null; prevMedian: number | null } | null;
  census: {
    sal: string;
    population: number;
    medianAge: number | null;
    householdIncomeWeekly: number | null;
    rentWeekly: number | null;
    mortgageMonthly: number | null;
    householdSize: number | null;
    ownedOutright: number | null;
    mortgaged: number | null;
    renting: number | null;
  } | null;
  schools: { name: string; type: string; years: string; km: number }[];
  transport: { mode: string; stop: string; km: number; routes: string[] }[];
};

export type SuburbProfile = { slug: string; name: string; postcode: string; indexable: boolean; updatedAt: Date; data: SuburbData };

export async function suburbProfile(slug: string): Promise<SuburbProfile | null> {
  const [r] = await publicQuery((tx) =>
    tx
      .select({ slug: suburbProfiles.slug, name: suburbProfiles.name, postcode: suburbProfiles.postcode, indexable: suburbProfiles.indexable, updatedAt: suburbProfiles.updatedAt, data: suburbProfiles.data })
      .from(suburbProfiles)
      .where(eq(suburbProfiles.slug, slug))
      .limit(1),
  );
  return r ? { ...r, data: r.data as SuburbData } : null;
}

/** Neighbour outlines for the small map, and their slugs for links. */
export async function suburbShapes(names: string[]): Promise<{ slug: string; name: string; shape: [number, number][][] }[]> {
  if (!names.length) return [];
  const rows = await publicQuery((tx) =>
    tx.select({ slug: suburbProfiles.slug, name: suburbProfiles.name, data: suburbProfiles.data }).from(suburbProfiles).where(inArray(suburbProfiles.name, names.slice(0, 30))),
  );
  return rows.map((r) => ({ slug: r.slug, name: r.name, shape: (r.data as SuburbData).shape }));
}

/** Indexable suburb slugs, for the sitemap and the suburbs index. */
export async function indexableSuburbs(): Promise<{ slug: string; name: string; updatedAt: Date }[]> {
  return publicQuery((tx) =>
    tx
      .select({ slug: suburbProfiles.slug, name: suburbProfiles.name, updatedAt: suburbProfiles.updatedAt })
      .from(suburbProfiles)
      .where(eq(suburbProfiles.indexable, true))
      .orderBy(asc(suburbProfiles.name)),
  );
}
