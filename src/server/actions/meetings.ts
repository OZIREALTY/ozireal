"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { defineAction, ActionError } from "./action";
import { bookingSettings, tasks } from "@/db/schema";
import { BookingError, cancelBookingById, recordOutcome } from "@/server/booking/book";

/**
 * Meetings page (owner, 2026-12-04): open hours and rules that the website follows,
 * cancelling with a required reason, and recording what happened. Cancel and outcome
 * write to the person's history, so their rolling brief rebuilds.
 */

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 09:00");
const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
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
