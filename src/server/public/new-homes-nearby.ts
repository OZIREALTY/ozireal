import { inArray } from "drizzle-orm";
import { suburbProfiles } from "@/db/schema";
import { NEW_HOMES_ON_SUBURB_PAGES } from "@/config/features";
import { pageContent } from "./content";
import { publicQuery } from "./tenant";

/**
 * The detachable connector between the New Homes page and the suburb guides (owner,
 * 2026-12-05). Suburb pages only ever call `newHomesNear`; they never read the New Homes
 * page themselves. Switched off in src/config/features.ts.
 *
 * Reads the published /new-homes-adelaide cards (heading = suburb), places each by its
 * suburb's centre, and returns available projects within a few kilometres.
 */
export type NearbyProject = { suburb: string; title: string; kind: string | null; price: string | null; km: number; same: boolean };

const base = (h: string) => h.replace(/\s*\(.*\)\s*$/, "").replace(/,\s*[A-Z]{2,3}$/, "").trim();
const km = (a: number, b: number, c: number, d: number) => {
  const r = Math.PI / 180;
  return 6371 * Math.hypot((d - b) * r * Math.cos(((a + c) / 2) * r), (c - a) * r);
};

export async function newHomesNear(here: { name: string; lat: number; lng: number }, maxKm = 6, limit = 4): Promise<NearbyProject[]> {
  if (!NEW_HOMES_ON_SUBURB_PAGES) return [];
  const doc = await pageContent("/new-homes-adelaide").catch(() => null);
  if (!doc) return [];
  type T = { type: string; heading?: string; headingEm?: string; kind?: string; price?: string; sold?: boolean };
  const cards = (doc.blocks as T[]).filter((b) => b.type === "text" && b.heading && b.price && !b.sold);
  const names = [...new Set(cards.map((c) => base(c.heading!)))];
  if (!names.length) return [];
  const spots = await publicQuery((tx) =>
    tx.select({ name: suburbProfiles.name, data: suburbProfiles.data }).from(suburbProfiles).where(inArray(suburbProfiles.name, names)),
  );
  const at = new Map(spots.map((s) => [s.name, s.data as { lat: number; lng: number }]));
  return cards
    .map((c) => {
      const p = at.get(base(c.heading!));
      if (!p) return null;
      const d = km(here.lat, here.lng, p.lat, p.lng);
      return { suburb: base(c.heading!), title: c.headingEm ?? c.kind ?? "New homes", kind: c.kind ?? null, price: c.price ?? null, km: +d.toFixed(1), same: base(c.heading!) === here.name };
    })
    .filter((x): x is NearbyProject => !!x && x.km <= maxKm)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}
