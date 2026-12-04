"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { defineAction, ActionError } from "./action";
import { eq } from "drizzle-orm";
import { bookings, bookingSettings, contacts, tasks } from "@/db/schema";
import { BookingError, cancelBookingById, createBooking, recordOutcome } from "@/server/booking/book";
import { adelaide, freeSlots } from "@/server/booking/slots";
import { calendarConnected } from "@/server/gcal/google";

/**
 * Meetings page (owner, 2026-12-04): open hours and rules that the website follows,
 * cancelling with a required reason, and recording what happened. Cancel and outcome
 * write to the person's history, so their rolling brief rebuilds.
 */

// Browsers may send "09:00:00"; keep "09:00". An empty box gets a clear message.
const HHMM = z
  .string()
  .trim()
  .min(1, "A time box is empty")
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:\d\d)?$/, "Use a time like 09:00")
  .transform((v) => v.slice(0, 5));
const DATE = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "A date box is empty");
const day = z.object({ on: z.boolean(), ranges: z.array(z.tuple([HHMM, HHMM])).max(4) });

const settingsInput = z.object({
  hours: z.record(z.enum(["0", "1", "2", "3", "4", "5", "6"]), day),
  minutes: z.coerce.number().int().min(15).max(120),
  gap: z.coerce.number().int().min(0).max(60),
  noticeHours: z.coerce.number().int().min(0).max(168),
  daysAhead: z.coerce.number().int().min(1).max(90),
  maxPerDay: z.coerce.number().int().min(1).max(20).nullable(),
  topics: z.array(z.string().trim().min(1).max(60)).min(1, "Keep at least one topic").max(12),
  daysOff: z.array(z.object({ from: DATE, to: DATE, label: z.string().trim().max(60) })).max(30),
  extraSlots: z.array(z.object({ date: DATE, from: HHMM, to: HHMM })).max(30),
});

export const saveBookingSettings = defineAction({
  input: settingsInput,
  async handler(input, ctx) {
    for (const d of Object.values(input.hours)) for (const [a, b] of d.ranges) if (a >= b) throw new ActionError(`Closing time must be after opening time (${a}–${b}).`);
    for (const x of input.extraSlots) if (x.from >= x.to) throw new ActionError(`Extra slot ${x.date}: end must be after start.`);
    for (const o of input.daysOff) if (o.from > o.to) throw new ActionError(`Days off "${o.label || o.from}": end date is before start date.`);
    const values = { ...input, tenantId: ctx.tenantId, updatedAt: new Date() };
    await ctx.tx.insert(bookingSettings).values(values).onConflictDoUpdate({ target: bookingSettings.tenantId, set: values });
    await ctx.audit({ kind: "edit", action: "Changed meeting open hours", target: "Booking settings", entityType: "booking_settings", entityId: ctx.tenantId });
    revalidatePath("/calendar");
    return { saved: true };
  },
});

export const cancelMeeting = defineAction({
  input: z.object({ id: z.string().uuid(), reason: z.string().trim().min(3, "Say why it is cancelled").max(500) }),
  async handler(input, ctx) {
    try {
      const r = await cancelBookingById(ctx.tenantId, input.id, input.reason);
      if (r.already) throw new ActionError("That meeting was already cancelled.");
    } catch (e) {
      if (e instanceof BookingError) throw new ActionError(e.message);
      throw e;
    }
    await ctx.audit({ kind: "edit", action: "Cancelled a meeting", target: input.reason.slice(0, 60), entityType: "booking", entityId: input.id });
    revalidatePath("/calendar");
    return { cancelled: true };
  },
});

export const setMeetingOutcome = defineAction({
  input: z.object({
    id: z.string().uuid(),
    outcome: z.enum(["went_well", "follow_up", "not_a_fit", "no_show"]),
    note: z.string().trim().max(2000).default(""),
  }),
  async handler(input, ctx) {
    let b;
    try {
      b = await recordOutcome(ctx.tenantId, input.id, input.outcome, input.note);
    } catch (e) {
      if (e instanceof BookingError) throw new ActionError(e.message);
      throw e;
    }
    // "Follow up" leaves a task for the agent; nothing is sent to the person.
    if (input.outcome === "follow_up") {
      await ctx.tx.insert(tasks).values({
        tenantId: ctx.tenantId,
        contactId: b.contactId,
        title: `Follow up with ${`${b.firstName} ${b.lastName}`.trim()} after the meeting`,
        details: [b.topic, input.note].filter(Boolean).join("\n") || null,
        priority: 2,
        status: "open",
        dueAt: new Date(Date.now() + 2 * 86_400_000),
      });
    }
    await ctx.audit({ kind: "edit", action: "Recorded a meeting outcome", target: input.outcome, entityType: "booking", entityId: input.id });
    revalidatePath("/calendar");
    revalidatePath("/tasks");
    return { saved: true };
  },
});

/**
 * Book a meeting with a contact from the Meetings page (owner, 2026-12-05): any date,
 * time and length the agent chooses. The contact gets the email with the Google Meet
 * link and a cancel link. It is the agent's own action with a fixed template, not an
 * AI draft, so it does not go through the approval queue.
 */
export const createAgentMeeting = defineAction({
  input: z.object({
    contactId: z.string().uuid("Choose a contact"),
    date: DATE,
    time: HHMM,
    minutes: z.coerce.number().int().min(15).max(240),
    topic: z.string().trim().min(1, "Say what it is about").max(80),
    note: z.string().trim().max(2000).default(""),
  }),
  async handler(input, ctx) {
    const [c] = await ctx.tx
      .select({ firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.emailRaw, phone: contacts.phoneRaw, dnc: contacts.doNotContact, gone: contacts.tombstonedAt })
      .from(contacts)
      .where(eq(contacts.id, input.contactId))
      .limit(1);
    if (!c || c.gone) throw new ActionError("That contact no longer exists.");
    if (!c.email) throw new ActionError("This contact has no email address. Add one first.");
    if (c.dnc) throw new ActionError("This contact is marked Do not contact.");
    if (!(await calendarConnected(ctx.tenantId))) throw new ActionError("Connect Google Calendar first (Settings).");
    const [y, m, d] = input.date.split("-").map(Number);
    const [hh, mm] = input.time.split(":").map(Number);
    const start = adelaide(y, m, d, hh, mm);
    if (start.getTime() < Date.now()) throw new ActionError("That time has already passed.");
    let r;
    try {
      r = await createBooking(
        ctx.tenantId,
        input.contactId,
        { start, topic: input.topic, note: input.note, firstName: c.firstName, lastName: c.lastName, email: c.email, phone: c.phone ?? "" },
        { minutes: input.minutes },
      );
    } catch (e) {
      if (e instanceof BookingError) throw new ActionError(e.message);
      throw e;
    }
    await ctx.audit({ kind: "edit", action: "Booked a meeting and emailed the Meet link", target: `${c.firstName} ${c.lastName}`.trim(), entityType: "booking", entityId: r.id });
    revalidatePath("/calendar");
    return { when: r.when };
  },
});

/** Put a meeting on the task list, due at the meeting time (owner, 2026-12-05). */
export const addMeetingTask = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    const [b] = await ctx.tx.select().from(bookings).where(eq(bookings.id, input.id)).limit(1);
    if (!b) throw new ActionError("That meeting no longer exists.");
    await ctx.tx.insert(tasks).values({
      tenantId: ctx.tenantId,
      contactId: b.contactId,
      title: `Meeting: ${`${b.firstName} ${b.lastName}`.trim()} (${b.topic})`,
      details: [b.note, b.meetUrl ? `Google Meet: ${b.meetUrl}` : ""].filter(Boolean).join("\n") || null,
      priority: 2,
      status: "open",
      dueAt: b.startsAt,
    });
    revalidatePath("/tasks");
    return { added: true };
  },
});

/** The next few free times from Google Calendar, for one-tap picks (owner, 2026-12-05). */
export const nextFreeTimes = defineAction({
  input: z.object({}),
  async handler(_input, ctx) {
    if (!(await calendarConnected(ctx.tenantId))) return { slots: [] as string[] };
    const days = await freeSlots(ctx.tenantId).catch(() => []);
    // Spread across days: up to two per day, six in all.
    const out: string[] = [];
    for (const d of days) {
      out.push(...d.slots.slice(0, 2));
      if (out.length >= 6) break;
    }
    return { slots: out.slice(0, 6) };
  },
});
