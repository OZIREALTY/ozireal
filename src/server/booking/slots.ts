import { busyBetween } from "@/server/gcal/google";

/**
 * Free meeting times for the website booking (owner, 2026-12-04). Hours are Adelaide
 * local time; daylight saving is handled by converting each wall-clock time through
 * Intl, never by a fixed offset.
 *
 * Defaults chosen at build time (owner to confirm): Mon–Fri 9:00–17:00, Sat 9:00–12:00,
 * 30-minute meetings, 15 minutes clear either side, at least 3 hours' notice, 30 days ahead.
 */
export const BOOKING = {
  tz: "Australia/Adelaide",
  minutes: 30,
  gap: 15,
  noticeHours: 3,
  daysAhead: 30,
  step: 30,
  /** 0 = Sunday. [startHour, startMin, endHour, endMin] */
  hours: {
    1: [9, 0, 17, 0],
    2: [9, 0, 17, 0],
    3: [9, 0, 17, 0],
    4: [9, 0, 17, 0],
    5: [9, 0, 17, 0],
    6: [9, 0, 12, 0],
  } as Record<number, [number, number, number, number]>,
};

/** Offset of Adelaide from UTC at an instant, in minutes. */
function offsetAt(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: BOOKING.tz,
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

/** The Adelaide calendar date (y, m, d, weekday) of an instant. */
export function adelaideDate(instant: Date) {
  const parts = new Intl.DateTimeFormat("en-AU", { timeZone: BOOKING.tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(instant);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(g("weekday"));
  return { y: Number(g("year")), m: Number(g("month")), d: Number(g("day")), wd };
}

export type DaySlots = { date: string; slots: string[] };

/** Every candidate start in the window, before the calendar is consulted. */
function candidates(now: Date): Date[] {
  const out: Date[] = [];
  const earliest = now.getTime() + BOOKING.noticeHours * 3600_000;
  for (let i = 0; i <= BOOKING.daysAhead; i++) {
    const day = adelaideDate(new Date(now.getTime() + i * 86400_000));
    const h = BOOKING.hours[day.wd];
    if (!h) continue;
    const open = adelaide(day.y, day.m, day.d, h[0], h[1]).getTime();
    const close = adelaide(day.y, day.m, day.d, h[2], h[3]).getTime();
    for (let t = open; t + BOOKING.minutes * 60000 <= close; t += BOOKING.step * 60000) {
      if (t >= earliest) out.push(new Date(t));
    }
  }
  // Two consecutive "days" can map to one Adelaide date near midnight UTC; dedupe.
  return [...new Map(out.map((d) => [d.getTime(), d])).values()];
}

function clashes(start: Date, busy: { start: Date; end: Date }[]) {
  const s = start.getTime() - BOOKING.gap * 60000;
  const e = start.getTime() + (BOOKING.minutes + BOOKING.gap) * 60000;
  return busy.some((b) => b.start.getTime() < e && b.end.getTime() > s);
}

/** Free slots grouped by Adelaide date (YYYY-MM-DD), times as ISO instants. */
export async function freeSlots(tenantId: string, now = new Date()): Promise<DaySlots[]> {
  const all = candidates(now);
  if (!all.length) return [];
  const busy = await busyBetween(tenantId, all[0], new Date(all[all.length - 1].getTime() + 2 * 3600_000));
  const byDay = new Map<string, string[]>();
  for (const c of all) {
    if (clashes(c, busy)) continue;
    const d = adelaideDate(c);
    const key = `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
    byDay.set(key, [...(byDay.get(key) ?? []), c.toISOString()]);
  }
  return [...byDay.entries()].map(([date, slots]) => ({ date, slots }));
}

/** Is this exact start still offered? Re-checked against the live calendar at booking. */
export async function slotStillFree(tenantId: string, start: Date, now = new Date()): Promise<boolean> {
  const offered = candidates(now).some((c) => c.getTime() === start.getTime());
  if (!offered) return false;
  const busy = await busyBetween(tenantId, new Date(start.getTime() - 3600_000), new Date(start.getTime() + 2 * 3600_000));
  return !clashes(start, busy);
}

/** "Wednesday 9 December, 11:30 – 12:00" in Adelaide time. */
export function whenLabel(start: Date) {
  const end = new Date(start.getTime() + BOOKING.minutes * 60000);
  const day = new Intl.DateTimeFormat("en-AU", { timeZone: BOOKING.tz, weekday: "long", day: "numeric", month: "long" }).format(start);
  const t = (d: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: BOOKING.tz, hour: "numeric", minute: "2-digit", hour12: false }).format(d);
  return `${day}, ${t(start)} – ${t(end)}`;
}
