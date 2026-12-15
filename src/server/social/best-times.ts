import { and, eq, gte, isNotNull } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { withTenant } from "@/db";
import { socialPosts } from "@/db/schema";

/**
 * When an approved post goes out (owner, 2026-12-15). Standard hours per network until
 * the agency's own posts have shown a better one: after MIN_POSTS posts with reach on a
 * network, the hour whose posts did best (reach + engagement) wins. Nothing is guessed:
 * the source says "standard" or "yours".
 */
export const STANDARD_HOUR: Record<string, number> = { instagram: 18, facebook: 19, linkedin: 8, google_business: 10 };
export const MIN_POSTS = 5;
const TZ = "Australia/Adelaide";

export type BestTime = {
  network: string;
  hour: number;
  source: "standard" | "yours";
  posts: number;
  /** 24 numbers 0..1, how well each hour has done (empty until there is data). */
  heat: number[];
  /** How much better the best hour did than the average, e.g. 2.1. */
  lift: number | null;
};

function parts(d: Date) {
  const f = new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "numeric", weekday: "short", hourCycle: "h23" }).formatToParts(d);
  const get = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return { hour: Number(get("hour")), minute: Number(get("minute")), weekday: get("weekday") };
}

/** Adelaide hour of a moment. */
export function adelaideHour(d: Date) {
  return parts(d).hour;
}

/**
 * The due moment. A picked time wins. Otherwise the first HH:00 Adelaide time at or after
 * approval at the network's hour (Adelaide is a half-hour zone, so walk in 15 minutes).
 * LinkedIn skips weekends.
 */
export function dueAt(network: string, approvedAt: Date, scheduledFor: Date | null, hour?: number): Date {
  if (scheduledFor) return scheduledFor;
  const want = hour ?? STANDARD_HOUR[network] ?? 10;
  const t = new Date(approvedAt);
  t.setUTCSeconds(0, 0);
  t.setUTCMinutes(Math.ceil(t.getUTCMinutes() / 15) * 15);
  for (let i = 0; i < 4 * 24 * 4; i++) {
    const p = parts(t);
    const weekendSkip = network === "linkedin" && (p.weekday === "Sat" || p.weekday === "Sun");
    if (p.hour === want && p.minute === 0 && !weekendSkip) return new Date(t);
    t.setUTCMinutes(t.getUTCMinutes() + 15);
  }
  return t;
}

export async function bestTimes(tenantId: string): Promise<Record<string, BestTime>> {
  const rows = await withTenant(tenantId, (tx) =>
    tx
      .select({ network: socialPosts.network, publishedAt: socialPosts.publishedAt, reach: socialPosts.reach, engagement: socialPosts.engagement })
      .from(socialPosts)
      .where(and(eq(socialPosts.status, "published"), isNotNull(socialPosts.publishedAt), gte(socialPosts.publishedAt, sql`now() - interval '180 days'`))),
  );
  const out: Record<string, BestTime> = {};
  for (const net of Object.keys(STANDARD_HOUR)) {
    const mine = rows.filter((r) => r.network === net);
    const measured = mine.filter((r) => r.reach != null);
    const sum = new Array(24).fill(0);
    const n = new Array(24).fill(0);
    for (const r of measured) {
      const h = adelaideHour(r.publishedAt!);
      sum[h] += (r.reach ?? 0) + 5 * (r.engagement ?? 0);
      n[h] += 1;
    }
    const avg = sum.map((s, h) => (n[h] ? s / n[h] : 0));
    const top = Math.max(0, ...avg);
    const heat = measured.length ? avg.map((a) => (top ? a / top : 0)) : [];
    let hour = STANDARD_HOUR[net];
    let source: BestTime["source"] = "standard";
    let lift: number | null = null;
    if (measured.length >= MIN_POSTS && top > 0) {
      hour = avg.indexOf(top);
      source = "yours";
      const overall = measured.reduce((s, r) => s + (r.reach ?? 0) + 5 * (r.engagement ?? 0), 0) / measured.length;
      lift = overall ? Math.round((top / overall) * 10) / 10 : null;
    }
    out[net] = { network: net, hour, source, posts: mine.length, heat, lift };
  }
  return out;
}
