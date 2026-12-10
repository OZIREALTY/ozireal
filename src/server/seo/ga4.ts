import { ExternalAccountClient, type BaseExternalAccountClient } from "google-auth-library";
import { unstable_cache } from "next/cache";
import { sql } from "drizzle-orm";
import { query } from "@/db";

/**
 * Google Analytics 4, read only (owner, 2026-12-09). Same keyless sign-in as Search
 * Console: the server's AWS role acts as ozirealty-seo@ozirealty-seo-8153, which the
 * owner added to the GA4 property as Viewer. Revoke it in GA4 > Property access.
 *
 * Read live and cached for an hour: a few small reports per range, no table to keep.
 * "Real visitors" are visitors from Australia; other countries are counted separately and
 * the low-engagement ones are shown as filtered bots (they inflate GA4's emails).
 */
const SA = "ozirealty-seo@ozirealty-seo-8153.iam.gserviceaccount.com";
const AUDIENCE =
  "//iam.googleapis.com/projects/22410673278/locations/global/workloadIdentityPools/aws-ozirealty/providers/aws-310";
export const GA4_PROPERTY = process.env.GA4_PROPERTY ?? "488352543";
const HOME_COUNTRY = "Australia";

let client: BaseExternalAccountClient | null = null;
function google() {
  if (client) return client;
  const c = ExternalAccountClient.fromJSON({
    type: "external_account",
    audience: AUDIENCE,
    subject_token_type: "urn:ietf:params:aws:token-type:aws4_request",
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SA}:generateAccessToken`,
    token_url: "https://sts.googleapis.com/v1/token",
    credential_source: {
      environment_id: "aws1",
      region_url: "http://169.254.169.254/latest/meta-data/placement/availability-zone",
      url: "http://169.254.169.254/latest/meta-data/iam/security-credentials",
      regional_cred_verification_url: "https://sts.{region}.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15",
      imdsv2_session_token_url: "http://169.254.169.254/latest/api/token",
    },
  });
  if (!c) throw new Error("Google Analytics sign-in is not configured.");
  c.scopes = ["https://www.googleapis.com/auth/analytics.readonly"];
  client = c;
  return c;
}

type Report = { rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] };

async function report(body: Record<string, unknown>) {
  const r = await google().request<Report>({
    url: `https://analyticsdata.googleapis.com/v1beta/properties/${GA4_PROPERTY}:runReport`,
    method: "POST",
    data: body,
  });
  // A report with no dimensions (the totals) comes back without dimensionValues.
  return (r.data.rows ?? []).map((x) => ({ d: (x.dimensionValues ?? []).map((v) => v.value), m: (x.metricValues ?? []).map((v) => Number(v.value)) }));
}

const home = { filter: { fieldName: "country", stringFilter: { value: HOME_COUNTRY } } };
const range = (days: number, offset = 0) => ({ startDate: `${days + offset}daysAgo`, endDate: offset ? `${offset + 1}daysAgo` : "today" });

export type Ga4Overview = {
  days: number;
  real: { users: number; prevUsers: number; engaged: number; prevEngaged: number };
  bots: { users: number; countries: string[] };
  /** Two years of days. Google figures are null for days it has not reported yet. */
  daily: { day: string; users: number; engaged: number; impressions: number | null; clicks: number | null }[];
  channels: { name: string; users: number; engaged: number }[];
  pages: { path: string; users: number; engaged: number; position: number | null; impressions: number; clicks: number }[];
  google: { clicks: number; impressions: number; position: number | null };
  todo: { icon: string; title: string; detail: string }[];
};

type Raw = Awaited<ReturnType<typeof fetchGa>>;

/** The GA4 reports only: no session, so it can be cached. */
async function fetchGa(days: number) {
  const metrics = [{ name: "activeUsers" }, { name: "engagementRate" }];
  const [cur, prev, countries, daily, channels, pages] = await Promise.all([
    report({ dateRanges: [range(days)], metrics, dimensionFilter: home }),
    report({ dateRanges: [range(days, days)], metrics, dimensionFilter: home }),
    report({ dateRanges: [range(days)], dimensions: [{ name: "country" }], metrics, limit: 50 }),
    // Two years of days, so the chart can pick any period and compare with the one before.
    report({ dateRanges: [{ startDate: "730daysAgo", endDate: "today" }], dimensions: [{ name: "date" }], metrics, dimensionFilter: home, orderBys: [{ dimension: { dimensionName: "date" } }], limit: 800 }),
    report({ dateRanges: [range(days)], dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics, dimensionFilter: home, orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }], limit: 8 }),
    report({ dateRanges: [range(days)], dimensions: [{ name: "pagePath" }], metrics, dimensionFilter: home, orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }], limit: 10 }),
  ]);
  return { cur, prev, countries, daily, channels, pages };
}

async function load(days: number, raw: Raw): Promise<Ga4Overview> {
  const { cur, prev, countries, daily, channels, pages } = raw;

  // Low-engagement traffic from abroad: almost all crawlers and bots.
  const botRows = countries.filter((r) => r.d[0] !== HOME_COUNTRY && r.m[1] < 0.2);
  const bots = { users: botRows.reduce((s, r) => s + r.m[0], 0), countries: botRows.slice(0, 4).map((r) => r.d[0]) };

  // Google Search Console for the same window, from the daily sync.
  const gsc = await query(async (tx) => {
    const byDay = await tx.execute<{ day: string; impressions: number; clicks: number }>(sql`
      select day::text as day, sum(impressions)::int as impressions, sum(clicks)::int as clicks from seo_search_daily
      where day > current_date - 730 group by 1 order by 1`);
    const [tot] = await tx.execute<{ clicks: number; impressions: number; pos: number | null }>(sql`
      select coalesce(sum(clicks),0)::int as clicks, coalesce(sum(impressions),0)::int as impressions,
             sum(position*impressions)/nullif(sum(impressions),0) as pos
      from seo_search_daily where day > current_date - ${days}::int`);
    const byPage = await tx.execute<{ path: string; clicks: number; impressions: number; pos: number | null }>(sql`
      select coalesce(nullif(regexp_replace(page, '^https?://[^/]+', ''), ''), '/') as path,
             sum(clicks)::int as clicks, sum(impressions)::int as impressions,
             sum(position*impressions)/nullif(sum(impressions),0) as pos
      from seo_search_daily where day > current_date - ${days}::int group by 1`);
    return { byDay: [...byDay], tot, byPage: [...byPage] };
  });
  const gPage = new Map(gsc.byPage.map((p) => [p.path.replace(/\/$/, "") || "/", p]));
  const gDay = new Map(gsc.byDay.map((d) => [d.day, d]));
  // Google reports 2-3 days late: days after its last one are "not reported yet", not zero.
  const gLast = gsc.byDay.length ? gsc.byDay[gsc.byDay.length - 1].day : "";

  const out: Ga4Overview = {
    days,
    real: { users: cur[0]?.m[0] ?? 0, prevUsers: prev[0]?.m[0] ?? 0, engaged: cur[0]?.m[1] ?? 0, prevEngaged: prev[0]?.m[1] ?? 0 },
    bots,
    daily: daily.map((r) => {
      const day = `${r.d[0].slice(0, 4)}-${r.d[0].slice(4, 6)}-${r.d[0].slice(6, 8)}`;
      const g = gDay.get(day);
      const late = day > gLast;
      return { day, users: r.m[0], engaged: Math.round(r.m[0] * (r.m[1] ?? 0)), impressions: late ? null : (g?.impressions ?? 0), clicks: late ? null : (g?.clicks ?? 0) };
    }),
    channels: channels.map((r) => ({ name: r.d[0], users: r.m[0], engaged: r.m[1] })),
    pages: pages.map((r) => {
      const g = gPage.get(r.d[0].replace(/\/$/, "") || "/");
      return { path: r.d[0], users: r.m[0], engaged: r.m[1], position: g?.pos != null ? Number(g.pos) : null, impressions: g?.impressions ?? 0, clicks: g?.clicks ?? 0 };
    }),
    google: { clicks: gsc.tot?.clicks ?? 0, impressions: gsc.tot?.impressions ?? 0, position: gsc.tot?.pos != null ? Number(gsc.tot.pos) : null },
    todo: [],
  };

  // Plain next steps from the numbers. Suggestions only; nothing changes the site.
  const seenNoClicks = [...gsc.byPage].filter((p) => p.impressions >= 200 && p.clicks === 0).sort((a, b) => b.impressions - a.impressions)[0];
  if (seenNoClicks)
    out.todo.push({ icon: "🎯", title: `${seenNoClicks.path} is seen ${seenNoClicks.impressions.toLocaleString("en-AU")}× in Google but gets no clicks`, detail: `Average position ${Number(seenNoClicks.pos ?? 0).toFixed(0)}. A sharper title and description could win clicks.` });
  const homeRow = out.pages.find((p) => p.path === "/");
  if (homeRow && homeRow.engaged < 0.5)
    out.todo.push({ icon: "🏠", title: `Homepage: ${Math.round(homeRow.engaged * 100)}% engaged`, detail: "Most visitors leave after one page. Make the first screen point to search, suburbs or booking Esi." });
  const ai = out.channels.find((c) => /ai/i.test(c.name));
  if (ai && ai.users > 0)
    out.todo.push({ icon: "🤖", title: `AI assistants sent ${ai.users} Australian ${ai.users === 1 ? "visitor" : "visitors"}`, detail: "Mostly ChatGPT. Keep llms.txt and the service pages current." });
  const lowPage = out.pages.filter((p) => p.path !== "/" && p.users >= 15 && p.engaged < 0.5).sort((a, b) => b.users - a.users)[0];
  if (lowPage)
    out.todo.push({ icon: "📄", title: `${lowPage.path}: only ${Math.round(lowPage.engaged * 100)}% engaged`, detail: `${lowPage.users} visitors, most leave quickly. Bring the main action higher up the page.` });
  if (bots.users > 0)
    out.todo.push({ icon: "🛡️", title: `${bots.users} bot visits ignored`, detail: `Low-engagement traffic from ${bots.countries.join(", ")}. GA4's emails count them; they are not buyers.` });
  return out;
}

/** Cached for an hour per range. Returns null when GA4 cannot be read (shown as a note, never an error). */
export async function getGa4Overview(days: number): Promise<Ga4Overview | null> {
  try {
    const raw = await unstable_cache(() => fetchGa(days), ["ga4-reports", String(days)], { revalidate: 3600 })();
    return await load(days, raw);
  } catch (e) {
    console.error("[ga4]", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Visitors who came from social networks (Social Media page, 2026-12-10), Australia only,
 * grouped by network. Read from GA4's session source; cached an hour.
 */
export type SocialVisits = { network: "facebook" | "instagram" | "linkedin" | "google_business" | "other"; users: number; prevUsers: number }[];
export async function getSocialVisits(days = 30): Promise<SocialVisits | null> {
  const pick = (s: string): SocialVisits[number]["network"] | null =>
    /facebook|fb\.|^m\.facebook|^l\.facebook/i.test(s) ? "facebook"
    : /instagram|^ig$/i.test(s) ? "instagram"
    : /linkedin|lnkd/i.test(s) ? "linkedin"
    : /business\.google|gbp|google_business|maps\.google/i.test(s) ? "google_business"
    : null;
  try {
    const run = () =>
      Promise.all([
        report({ dateRanges: [range(days)], dimensions: [{ name: "sessionSource" }], metrics: [{ name: "activeUsers" }], dimensionFilter: home, limit: 200 }),
        report({ dateRanges: [range(days, days)], dimensions: [{ name: "sessionSource" }], metrics: [{ name: "activeUsers" }], dimensionFilter: home, limit: 200 }),
      ]);
    const [cur, prev] = await unstable_cache(run, ["ga4-social", String(days)], { revalidate: 3600 })();
    const out = new Map<string, { users: number; prevUsers: number }>();
    for (const [rows, k] of [[cur, "users"], [prev, "prevUsers"]] as const) {
      for (const r of rows) {
        const n = pick(r.d[0] ?? "");
        if (!n) continue;
        const o = out.get(n) ?? { users: 0, prevUsers: 0 };
        o[k] += r.m[0] ?? 0;
        out.set(n, o);
      }
    }
    return (["facebook", "instagram", "linkedin", "google_business"] as const).map((network) => ({ network, ...(out.get(network) ?? { users: 0, prevUsers: 0 }) }));
  } catch (e) {
    console.error("[ga4-social]", e instanceof Error ? e.message : e);
    return null;
  }
}
