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

/**
 * The explorer map (owner, 2026-12-05): metro suburbs pre-drawn into one SVG coordinate
 * space on the server, with only the figures the explorer filters on. Kept small so it
 * loads quickly on a phone.
 */
export type ExplorerSuburb = {
  slug: string;
  name: string;
  d: string;
  cx: number;
  cy: number;
  median: number | null;
  sales: number | null;
  gpoKm: number;
  population: number | null;
  renting: number | null;
  trainKm: number | null;
  primaryKm: number | null;
  primary: string | null;
};

/** Web Mercator latitude, in degrees, so the suburbs line up with street map tiles. */
export const mercY = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;
export type MapGeo = { minx: number; maxy: number; k: number };

/** The few fields the "Find my suburb" quiz needs, for pages other than the explorer. */
export async function quizSuburbs(): Promise<Pick<ExplorerSuburb, "slug" | "name" | "median" | "gpoKm" | "trainKm" | "primaryKm">[]> {
  const { items } = await explorerData();
  return items.filter((s) => s.median).map(({ slug, name, median, gpoKm, trainKm, primaryKm }) => ({ slug, name, median, gpoKm, trainKm, primaryKm }));
}

export async function explorerData(): Promise<{ w: number; h: number; geo: MapGeo; items: ExplorerSuburb[] }> {
  const rows = await publicQuery((tx) =>
    tx.select({ slug: suburbProfiles.slug, name: suburbProfiles.name, data: suburbProfiles.data }).from(suburbProfiles),
  );
  const metro = rows
    .map((r) => ({ slug: r.slug, name: r.name, d: r.data as SuburbData }))
    .filter(({ d }) => d.shape.length && d.lng > 138.42 && d.lng < 138.85 && d.lat > -35.25 && d.lat < -34.6 && (d.price || (d.census?.population ?? 0) >= 300));
  const pts = metro.flatMap(({ d }) => d.shape.flat());
  const minx = Math.min(...pts.map((p) => p[0])), maxx = Math.max(...pts.map((p) => p[0]));
  const miny = mercY(Math.min(...pts.map((p) => p[1]))), maxy = mercY(Math.max(...pts.map((p) => p[1])));
  const W = 1000;
  const k = W / (maxx - minx);
  const H = Math.round((maxy - miny) * k);
  const pt = (x: number, y: number) => `${Math.round((x - minx) * k)},${Math.round((maxy - mercY(y)) * k)}`;
  const items = metro.map(({ slug, name, d }) => {
    const path = d.shape
      .map((ring) => {
        const out: string[] = [];
        for (const [x, y] of ring) { const s = pt(x, y); if (out[out.length - 1] !== s) out.push(s); }
        return out.length > 2 ? `M${out.join("L")}Z` : "";
      })
      .join("");
    const train = d.transport.find((t) => t.mode === "Train");
    const prim = d.schools.find((s) => s.type !== "Secondary");
    const ok = d.price && (d.price.sales ?? 0) >= 5;
    return {
      slug, name, d: path,
      cx: Math.round((d.lng - minx) * k), cy: Math.round((maxy - mercY(d.lat)) * k),
      median: ok ? d.price!.median : null, sales: d.price?.sales ?? null,
      gpoKm: d.gpoKm, population: d.census?.population ?? null, renting: d.census?.renting ?? null,
      trainKm: train?.km ?? null, primaryKm: prim?.km ?? null, primary: prim?.name ?? null,
    };
  });
  return { w: W, h: H, geo: { minx, maxy, k }, items };
}
