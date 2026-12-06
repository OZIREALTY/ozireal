/**
 * Build the suburb profiles file from the government open data (owner, 2026-12-05).
 *
 *   node scripts/build-suburb-data.mjs <data-dir> <out.json>
 *
 * <data-dir> holds the downloaded sources, unchanged:
 *   suburbs/Suburbs_GDA2020.geojson            SA Government suburb boundaries (CC BY 4.0)
 *   vg_*.xlsx                                   Valuer-General metro median house sales, one file per quarter,
 *                                               the last 4 quarters (CC BY 4.0)
 *   abs/2021 Census GCP Suburbs and Localities for SA/  ABS 2021 Census DataPack (CC BY 4.0)
 *   abs/Metadata/2021Census_geog_desc_1st_2nd_3rd_release.xlsx
 *   schools.csv                                 SA Dept for Education school sites (CC BY 4.0)
 *   gtfs/{stops,routes,trips,stop_times}.txt    Adelaide Metro GTFS (CC BY 4.0)
 *
 * Nothing is estimated: each field is copied or measured from a source, and a field the
 * source doesn't have is left out. The output is loaded with scripts/import-suburb-data.ts.
 */
import { readFileSync, writeFileSync, createReadStream } from "node:fs";
import readline from "node:readline";
import readXlsxFile from "read-excel-file/node";

const [D, OUT] = process.argv.slice(2);
if (!D || !OUT) throw new Error("usage: build-suburb-data.mjs <data-dir> <out.json>");
const VG_QUARTER = process.env.VG_QUARTER ?? "12 months to Sep 2026";
const VG_FILES = (process.env.VG_FILES ?? "vg_2025q4,vg_2026q1,vg_2026q2,vg_2026q3").split(",");
const GPO = [-34.9255, 138.5998];

const split = (l) => {
  const o = [];
  let cur = "", q = false;
  for (const ch of l.replace(/\r$/, "")) {
    if (ch === '"') q = !q;
    else if (ch === "," && !q) { o.push(cur); cur = ""; } else cur += ch;
  }
  o.push(cur);
  return o;
};
const csv = (f) => {
  const [h, ...r] = readFileSync(f, "utf8").trim().split(/\n/);
  const H = split(h);
  return r.map((l) => { const c = split(l); return Object.fromEntries(H.map((k, i) => [k, c[i]])); });
};
const km = (a, b, c, d) => {
  const r = Math.PI / 180;
  return 6371 * Math.hypot((d - b) * r * Math.cos(((a + c) / 2) * r), (c - a) * r);
};
const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase()).replace(/\bMc([a-z])/g, (_, c) => `Mc${c.toUpperCase()}`);
const sheetRows = (out) => (Array.isArray(out[0]) ? out : out[0].data);

// ── Boundaries: centre, simplified outline, neighbours ───────────────────
const geo = JSON.parse(readFileSync(`${D}/suburbs/Suburbs_GDA2020.geojson`, "utf8"));
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const d = (p, a, b) => {
    const [x, y] = p, [x1, y1] = a, [x2, y2] = b;
    const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy || 1e-18;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L));
    return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
  };
  let max = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) { const v = d(pts[i], pts[0], pts[pts.length - 1]); if (v > max) { max = v; idx = i; } }
  if (max <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}
const subs = geo.features.map((f) => {
  const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  const outer = polys.map((p) => p[0]);
  const all = outer.flat();
  const cx = all.reduce((s, p) => s + p[0], 0) / all.length, cy = all.reduce((s, p) => s + p[1], 0) / all.length;
  const shape = outer.map((r) => simplify(r, 0.00025).map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)])).filter((r) => r.length >= 4);
  const keyset = new Set(all.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`));
  const bbox = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
  return { name: title(f.properties.suburb), postcode: f.properties.postcode, lat: +cy.toFixed(5), lng: +cx.toFixed(5), shape, keyset, bbox };
});
for (const s of subs) {
  s.neighbours = [];
  for (const o of subs) {
    if (o === s || o.bbox[0] > s.bbox[2] + 0.001 || o.bbox[2] < s.bbox[0] - 0.001 || o.bbox[1] > s.bbox[3] + 0.001 || o.bbox[3] < s.bbox[1] - 0.001) continue;
    let shared = 0;
    for (const k of o.keyset) if (s.keyset.has(k) && ++shared >= 2) break;
    if (shared >= 2) s.neighbours.push(o.name);
  }
}
console.log("boundaries", subs.length);

// ── Valuer-General prices ─────────────────────────────────────────────────
// Four quarters, so a suburb with a few sales a quarter still gets a figure (owner,
// 2026-12-06). The source gives a median per quarter, not per year, so the 12-month
// median is each quarter's median weighted by its number of sales.
const acc = new Map();
for (const f of VG_FILES) {
  for (const r of sheetRows(await readXlsxFile(`${D}/${f}.xlsx`)).slice(1)) {
    if (!r[1]) continue;
    const k = title(String(r[1]));
    const a = acc.get(k) ?? { council: title(String(r[0] ?? "")), s: 0, w: 0, ps: 0, pw: 0 };
    if (r[4] && r[5]) { a.s += r[4]; a.w += r[4] * r[5]; }
    if (r[2] && r[3]) { a.ps += r[2]; a.pw += r[2] * r[3]; }
    acc.set(k, a);
  }
}
const vg = new Map();
for (const [k, a] of acc) {
  vg.set(k, {
    council: a.council,
    sales: a.s || null, median: a.s ? Math.round(a.w / a.s) : null,
    prevSales: a.ps || null, prevMedian: a.ps ? Math.round(a.pw / a.ps) : null,
  });
}
console.log("vg suburbs", vg.size);

// ── ABS Census by suburb ──────────────────────────────────────────────────
const geog = await readXlsxFile(`${D}/abs/Metadata/2021Census_geog_desc_1st_2nd_3rd_release.xlsx`, { getSheets: true }).catch(() => null);
const sheets = await readXlsxFile(`${D}/abs/Metadata/2021Census_geog_desc_1st_2nd_3rd_release.xlsx`).catch(() => []);
const nonAbs = (Array.isArray(sheets[0]) ? [] : sheets).find((s) => s.sheet === "2021_ASGS_Non_ABS_Structures");
void geog;
const salName = new Map();
// SA suburb codes start SAL4; the "(SA)" suffix only appears on names shared with other states.
for (const r of nonAbs?.data ?? []) if (r[0] === "SAL" && /^SAL4/.test(String(r[1]))) salName.set(String(r[1]), String(r[3]).replace(/ \(SA\)$/, ""));
const A = `${D}/abs/2021 Census GCP Suburbs and Localities for SA/2021Census_`;
const g01 = new Map(csv(A + "G01_SA_SAL.csv").map((r) => [r.SAL_CODE_2021, r]));
const g02 = new Map(csv(A + "G02_SA_SAL.csv").map((r) => [r.SAL_CODE_2021, r]));
const g37 = new Map(csv(A + "G37_SA_SAL.csv").map((r) => [r.SAL_CODE_2021, r]));
const census = new Map();
for (const [code, name] of salName) {
  const a = g01.get(code), b = g02.get(code), c = g37.get(code);
  if (!a || !b) continue;
  const tot = +(c?.Total_Total ?? 0);
  const pct = (v) => (tot > 0 ? Math.round((100 * +v) / tot) : null);
  census.set(name, {
    sal: code,
    population: +a.Tot_P_P,
    medianAge: +b.Median_age_persons || null,
    householdIncomeWeekly: +b.Median_tot_hhd_inc_weekly || null,
    rentWeekly: +b.Median_rent_weekly || null,
    mortgageMonthly: +b.Median_mortgage_repay_monthly || null,
    householdSize: +b.Average_household_size || null,
    ownedOutright: c ? pct(c.O_OR_Total) : null,
    mortgaged: c ? pct(c.O_MTG_Total) : null,
    renting: c ? pct(c.R_Tot_Total) : null,
  });
}
console.log("census suburbs", census.size);

// ── Schools (government) ──────────────────────────────────────────────────
const schools = csv(`${D}/schools.csv`)
  .filter((s) => /Primary|Secondary|Combined|Area School|R-12|Aboriginal/i.test(s.Type_of_Schooling))
  .map((s) => ({ name: s.School_Name, type: /Secondary/i.test(s.Type_of_Schooling) && !/Combined/i.test(s.Type_of_Schooling) ? "Secondary" : /Combined|R-12|Area/i.test(s.Type_of_Schooling) ? "Primary and secondary" : "Primary", years: s.Year_Levels, lat: +s.Latitude, lng: +s.Longitude }))
  .filter((s) => s.lat && s.lng);
console.log("schools", schools.length);

// ── Transport (Adelaide Metro GTFS) ──────────────────────────────────────
const stops = csv(`${D}/gtfs/stops.txt`).filter((s) => s.stop_lat && !s.location_type || s.location_type === "0");
const routes = new Map(csv(`${D}/gtfs/routes.txt`).map((r) => [r.route_id, { type: r.route_type, name: r.route_short_name }]));
const trip = new Map(csv(`${D}/gtfs/trips.txt`).map((t) => [t.trip_id, t.route_id]));
const stopRoutes = new Map();
const rl = readline.createInterface({ input: createReadStream(`${D}/gtfs/stop_times.txt`) });
let first = true;
for await (const l of rl) {
  if (first) { first = false; continue; }
  const c = l.split(",");
  const r = routes.get(trip.get(c[0]));
  if (!r) continue;
  let set = stopRoutes.get(c[3]);
  if (!set) stopRoutes.set(c[3], (set = new Set()));
  set.add(`${r.type}|${r.name}`);
}
const MODE = { "0": "Tram", "2": "Train", "3": "Bus", "701": "Bus", "712": "Bus", "715": "Bus" };
const stopList = stops
  .filter((s) => stopRoutes.has(s.stop_id))
  .map((s) => ({ name: s.stop_name, lat: +s.stop_lat, lng: +s.stop_lon, routes: [...stopRoutes.get(s.stop_id)].map((x) => x.split("|")) }));
console.log("stops with service", stopList.length);

// ── Assemble ──────────────────────────────────────────────────────────────
const out = [];
for (const s of subs) {
  const near = (list, n) => list.map((x) => ({ ...x, km: km(s.lat, s.lng, x.lat, x.lng) })).sort((a, b) => a.km - b.km).slice(0, n);
  const sc = [...near(schools.filter((x) => x.type !== "Secondary"), 3), ...near(schools.filter((x) => x.type !== "Primary"), 2)]
    .filter((x) => x.km <= 8)
    .map((x) => ({ name: x.name, type: x.type, years: x.years, km: +x.km.toFixed(1) }));
  const transport = [];
  for (const mode of ["Train", "Tram", "Bus"]) {
    const cand = stopList.filter((x) => x.routes.some(([t]) => MODE[t] === mode));
    const best = near(cand, 1)[0];
    if (!best || best.km > 3) continue;
    const within = cand.filter((x) => km(s.lat, s.lng, x.lat, x.lng) <= 0.8);
    const names = [...new Set(within.flatMap((x) => x.routes.filter(([t]) => MODE[t] === mode).map(([, n]) => n)))].slice(0, 10);
    transport.push({ mode, stop: best.name, km: +best.km.toFixed(1), routes: names });
  }
  const price = vg.get(s.name) ?? null;
  const c = census.get(s.name) ?? null;
  out.push({
    name: s.name, postcode: s.postcode, lat: s.lat, lng: s.lng,
    gpoKm: +km(s.lat, s.lng, GPO[0], GPO[1]).toFixed(1),
    shape: s.shape, neighbours: s.neighbours.sort(),
    price: price && (price.sales || price.prevSales) ? { ...price, quarter: VG_QUARTER } : null,
    census: c, schools: sc, transport,
  });
}
writeFileSync(OUT, JSON.stringify(out));
const full = out.filter((x) => x.price?.sales >= 5 && x.census).length;
console.log("profiles", out.length, "with price>=5 sales and census", full, "with census", out.filter((x) => x.census).length);
