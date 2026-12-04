/**
 * Load the suburb profiles built by scripts/build-suburb-data.mjs (owner, 2026-12-05).
 *
 *   tsx scripts/import-suburb-data.ts <suburb-profiles.json>
 *
 * Replaces every row in one transaction, so a refresh (e.g. a new Valuer-General quarter)
 * never leaves a half-updated set. `indexable` decides which pages Google is invited to
 * index: a suburb needs real substance (a price from 5+ sales and census, or a sizeable
 * population) to avoid hundreds of thin pages.
 */
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { systemTenantId, withTenant } from "@/db";
import { suburbProfiles } from "@/db/schema";

const file = process.argv[2];
if (!file) throw new Error("usage: tsx scripts/import-suburb-data.ts <suburb-profiles.json>");

type P = { name: string; postcode: string; price: { sales: number | null } | null; census: { population: number } | null };
const rows = JSON.parse(readFileSync(file, "utf8")) as P[];
const base = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const count = new Map<string, number>();
for (const r of rows) count.set(base(r.name), (count.get(base(r.name)) ?? 0) + 1);

async function main() {
  const tenantId = await systemTenantId();
  const values = rows.map((r) => {
    const b = base(r.name);
    const slug = count.get(b)! > 1 ? `${b}-${r.postcode}` : b;
    const indexable = !!r.census && ((r.price?.sales ?? 0) >= 5 || r.census.population >= 3000);
    return { tenantId, slug, name: r.name, postcode: r.postcode, data: r, indexable, updatedAt: new Date() };
  });
  await withTenant(tenantId, async (tx) => {
    await tx.execute(sql`delete from suburb_profiles`);
    for (let i = 0; i < values.length; i += 200) await tx.insert(suburbProfiles).values(values.slice(i, i + 200));
  });
  console.log(`${values.length} profiles loaded, ${values.filter((v) => v.indexable).length} indexable.`);
  process.exit(0);
}
main();
