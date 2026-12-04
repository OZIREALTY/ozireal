import { and, eq, gte } from "drizzle-orm";
import { withTenant } from "@/db";
import { bookings, bookingSettings, type DayHours } from "@/db/schema";
import { busyBetween } from "@/server/gcal/google";

/**
 * Free meeting times for the website booking. Open hours and rules come from the
 * Meetings page (booking_settings, 0043); Google Calendar still blocks busy times.
 * Hours are Adelaide local time; daylight saving is handled by converting each
 * wall-clock time through Intl, never by a fixed offset.
 */
export const TZ = "Australia/Adelaide";

export type BookingRules = {
  hours: Record<string, DayHours>;
  minutes: number;
  gap: number;
  noticeHours: number;
  daysAhead: number;
  maxPerDay: number | null;
  topics: string[];
  daysOff: { from: string; to: string; label: string }[];
  extraSlots: { date: string; from: string; to: string }[];
};

const weekday = (from: string, to: string): DayHours => ({ on: true, ranges: [[from, to]] });
export const DEFAULT_RULES: BookingRules = {
  hours: {
    "0": { on: false, ranges: [] },
    "1": weekday("09:00", "17:00"),
    "2": weekday("09:00", "17:00"),
    "3": weekday("09:00", "17:00"),
    "4": weekday("09:00", "17:00"),
    "5": weekday("09:00", "17:00"),
    "6": weekday("09:00", "12:00"),
  },
  minutes: 30,
  gap: 15,
  noticeHours: 3,
  daysAhead: 30,
  maxPerDay: null,
  topics: ["Selling my home", "Renting out my property", "Buying", "Investing", "Property management", "Something else"],
  daysOff: [],
  extraSlots: [],
};

export async function getRules(tenantId: string): Promise<BookingRules> {
  const [r] = await withTenant(tenantId, (tx) => tx.select().from(bookingSettings).where(eq(bookingSettings.tenantId, tenantId)).limit(1));
  if (!r) return DEFAULT_RULES;
  return {
    hours: r.hours,
    minutes: r.minutes,
    gap: r.gap,
    noticeHours: r.noticeHours,
    daysAhead: r.daysAhead,
    maxPerDay: r.maxPerDay,
    topics: r.topics.length ? r.topics : DEFAULT_RULES.topics,
    daysOff: r.daysOff ?? [],
    extraSlots: r.extraSlots ?? [],
  };
}

/** Offset of Adelaide from UTC at an instant, in minutes. */
function offsetAt(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(instant);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/** An Adelaide wall-clock time as a real instant. */
export function adelaide(y: number, m: number, d: number, h: number, min: number): Date {
  const guess = Date.UTC(y, m - 1, d, h, min);
  let t = guess - offsetAt(new Date(guess)) * 60000;
  t = guess - offsetAt(new Date(t)) * 60000;
  return new Date(t);
}

/** The Adelaide calendar date (y, m, d, weekday, key) of an instant. */
export function adelaideDate(instant: Date) {
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(instant);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  const y = Number(g("year")), m = Number(g("month")), d = Number(g("day"));
  return { y, m, d, wd, key: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` };
}

const hm = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return { h: h || 0, m: m || 0 };
};

export type DaySlots = { date: string; slots: string[] };

/** Every candidate start in the window, before the calendar is consulted. */
function candidates(rules: BookingRules, now: Date): Date[] {
  const out = new Map<number, Date>();
  const earliest = now.getTime() + rules.noticeHours * 3600_000;
  const len = rules.minutes * 60000;
  const step = Math.max(15, Math.min(rules.minutes, 60)) * 60000;
  for (let i = 0; i <= rules.daysAhead; i++) {
    const day = adelaideDate(new Date(now.getTime() + i * 86400_000));
    if (rules.daysOff.some((o) => day.key >= o.from && day.key <= o.to)) continue;
    const h = rules.hours[String(day.wd)];
    const ranges: [string, string][] = [...(h?.on ? h.ranges : []), ...rules.extraSlots.filter((x) => x.date === day.key).map((x) => [x.from, x.to] as [string, string])];
    for (const [a, b] of ranges) {
      const s = hm(a), e = hm(b);
      const open = adelaide(day.y, day.m, day.d, s.h, s.m).getTime();
      const close = adelaide(day.y, day.m, day.d, e.h, e.m).getTime();
      for (let t = open; t + len <= close; t += step) if (t >= earliest) out.set(t, new Date(t));
    }
  }
  return [...out.values()].sort((a, b) => a.getTime() - b.getTime());
}

function clashes(rules: BookingRules, start: Date, busy: { start: Date; end: Date }[]) {
  const s = start.getTime() - rules.gap * 60000;
  const e = start.getTime() + (rules.minutes + rules.gap) * 60000;
  return busy.some((b) => b.start.getTime() < e && b.end.getTime() > s);
}

/** Booked meetings per Adelaide date, for the daily limit. */
async function bookedPerDay(tenantId: string, from: Date) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.select({ startsAt: bookings.startsAt }).from(bookings).where(and(eq(bookings.status, "booked"), gte(bookings.startsAt, from))),
  );
  const n = new Map<string, number>();
  for (const r of rows) {
    const k = adelaideDate(r.startsAt).key;
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return n;
}

/** Free slots grouped by Adelaide date (YYYY-MM-DD), times as ISO instants. */
export async function freeSlots(tenantId: string, now = new Date(), rules?: BookingRules): Promise<DaySlots[]> {
  const r = rules ?? (await getRules(tenantId));
  const all = candidates(r, now);
  if (!all.length) return [];
  const [busy, perDay] = await Promise.all([
    busyBetween(tenantId, new Date(all[0].getTime() - 2 * 3600_000), new Date(all[all.length - 1].getTime() + 3 * 3600_000)),
    r.maxPerDay ? bookedPerDay(tenantId, new Date(now.getTime() - 86400_000)) : Promise.resolve(new Map<string, number>()),
  ]);
  const byDay = new Map<string, string[]>();
  for (const c of all) {
    const key = adelaideDate(c).key;
    if (r.maxPerDay && (perDay.get(key) ?? 0) >= r.maxPerDay) continue;
    if (clashes(r, c, busy)) continue;
    byDay.set(key, [...(byDay.get(key) ?? []), c.toISOString()]);
  }
  return [...byDay.entries()].map(([date, slots]) => ({ date, slots }));
}

/** Is this exact start still offered? Re-checked against the live calendar at booking. */
export async function slotStillFree(tenantId: string, start: Date, now = new Date()): Promise<boolean> {
  const r = await getRules(tenantId);
  if (!candidates(r, now).some((c) => c.getTime() === start.getTime())) return false;
  if (r.maxPerDay) {
    const per = await bookedPerDay(tenantId, new Date(start.getTime() - 86400_000));
    if ((per.get(adelaideDate(start).key) ?? 0) >= r.maxPerDay) return false;
  }
  const busy = await busyBetween(tenantId, new Date(start.getTime() - 3600_000), new Date(start.getTime() + 3 * 3600_000));
  return !clashes(r, start, busy);
}

/** "Wednesday 9 December, 11:30 – 12:00" in Adelaide time. */
export function whenLabel(start: Date, end?: Date) {
  const day = new Intl.DateTimeFormat("en-AU", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(start);
  const t = (d: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: false }).format(d);
  return end ? `${day}, ${t(start)} – ${t(end)}` : `${day}, ${t(start)}`;
}
