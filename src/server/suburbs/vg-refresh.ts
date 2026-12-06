/**
 * Keep suburb house prices current from the Valuer-General (owner, 2026-12-06: "automatic").
 *
 * Once a week the worker checks the "Metro Median House Sales" dataset on data.sa.gov.au
 * (CC BY 4.0). When a newer quarter has been published it downloads the latest four
 * quarterly files and rewrites each suburb's price as a 12-month figure, exactly as
 * scripts/build-suburb-data.mjs does: sales added up, and the quarterly medians weighted
 * by their sales (the source has no yearly median). Nothing else in a profile changes.
 * `indexable` is re-decided with the same rule as the import script.
 */
import readXlsxFile from "read-excel-file/node";
import { sql } from "drizzle-orm";
import { systemTenantId, withTenant } from "@/db";

const DATASET = "https://data.sa.gov.au/data/api/3/action/package_show?id=0d447195-1158-4a3c-8cc7-0e333b87eb72";
const MONTH = ["", "Mar", "Jun", "Sep", "Dec"];

const title = (s: string) =>
  s.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase()).replace(/\bMc([a-z])/g, (_, c: string) => `Mc${c.toUpperCase()}`);

type Resource = { url: string; key: number; year: number; q: number };
type Price = { council: string; sales: number | null; median: number | null; prevSales: number | null; prevMedian: number | null; quarter: string };

/** The quarterly files listed on the dataset, newest first (names like lsg_stats_2026_q1 or _2026_3q). */
async function quarterFiles(): Promise<Resource[]> {
  const r = await fetch(DATASET, { signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`data.sa.gov.au answered ${r.status}`);
  const j = (await r.json()) as { result?: { resources?: { url?: string }[] } };
  const out: Resource[] = [];
  for (const res of j.result?.resources ?? []) {
    const m = res.url?.match(/lsg_stats_(\d{4})_(?:q(\d)|(\d)q)\.xlsx$/i);
    if (!m || !res.url) continue;
    const year = +m[1], q = +(m[2] ?? m[3]);
    if (q >= 1 && q <= 4) out.push({ url: res.url, year, q, key: year * 10 + q });
  }
  return [...new Map(out.map((x) => [x.key, x])).values()].sort((a, b) => b.key - a.key);
}

export async function refreshValuerGeneral(): Promise<string> {
  const files = (await quarterFiles()).slice(0, 4);
  if (files.length < 4) return `only ${files.length} quarterly files found; nothing changed`;
  const label = `12 months to ${MONTH[files[0].q]} ${files[0].year}`;

  const tenantId = await systemTenantId();
  const current = await withTenant(tenantId, (tx) =>
    tx.execute<{ n: number }>(sql`select count(*)::int as n from suburb_profiles where data->'price'->>'quarter' = ${label}`),
  );
  if ((current[0]?.n ?? 0) > 0) return `already on ${label}`;

  const acc = new Map<string, { council: string; s: number; w: number; ps: number; pw: number }>();
  for (const f of files) {
    const res = await fetch(f.url, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`could not download ${f.url} (${res.status})`);
    const sheets = (await readXlsxFile(Buffer.from(await res.arrayBuffer()))) as unknown;
    const rows = (Array.isArray((sheets as unknown[][])[0]) ? sheets : (sheets as { data: unknown[][] }[])[0].data) as unknown[][];
    for (const r of rows.slice(1)) {
      if (!r[1]) continue;
      const k = title(String(r[1]));
      const a = acc.get(k) ?? { council: title(String(r[0] ?? "")), s: 0, w: 0, ps: 0, pw: 0 };
      const n = (i: number) => (typeof r[i] === "number" ? (r[i] as number) : 0);
      if (n(4) && n(5)) { a.s += n(4); a.w += n(4) * n(5); }
      if (n(2) && n(3)) { a.ps += n(2); a.pw += n(2) * n(3); }
      acc.set(k, a);
    }
  }
  if (acc.size < 100) throw new Error(`only ${acc.size} suburbs read from the Valuer-General files; refusing to update`);

  const price = (name: string): Price | null => {
    const a = acc.get(name);
    if (!a || !(a.s || a.ps)) return null;
    return {
      council: a.council,
      sales: a.s || null, median: a.s ? Math.round(a.w / a.s) : null,
      prevSales: a.ps || null, prevMedian: a.ps ? Math.round(a.pw / a.ps) : null,
      quarter: label,
    };
  };

  const changed = await withTenant(tenantId, async (tx) => {
    const rows = await tx.execute<{ slug: string; name: string; pop: number | null; census: boolean }>(
      sql`select slug, name, (data->'census'->>'population')::int as pop, (data ? 'census' and data->'census' <> 'null'::jsonb) as census from suburb_profiles`,
    );
    let n = 0;
    for (const r of rows) {
      const p = price(r.name);
      const indexable = r.census && ((p?.sales ?? 0) >= 5 || (r.pop ?? 0) >= 3000);
      await tx.execute(sql`
        update suburb_profiles
           set data = jsonb_set(data, '{price}', ${JSON.stringify(p)}::jsonb),
               indexable = ${indexable},
               updated_at = now()
         where slug = ${r.slug}`);
      n++;
    }
    return n;
  });
  const idx = await withTenant(tenantId, (tx) => tx.execute<{ n: number }>(sql`select count(*)::int as n from suburb_profiles where indexable`));
  return `updated ${changed} suburbs to ${label}; ${idx[0]?.n ?? "?"} indexable`;
}
