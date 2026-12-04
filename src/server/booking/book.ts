import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { withTenant } from "@/db";
import { bookings } from "@/db/schema";
import { createMeeting, deleteMeeting } from "@/server/gcal/google";
import { ALERT_TO, SIGNATURE_HTML, sendPlain } from "@/server/outbound/notices";
import { getRules, slotStillFree, whenLabel } from "./slots";
import { ingestThrough } from "@/server/intake";

/**
 * Website meeting bookings (owner, 2026-12-04). These emails are fixed confirmations of
 * what the person just asked for, not marketing and not AI-written, so like the enquiry
 * receipt they go out without the approval queue (§3.1 covers AI drafts). Keep them free
 * of promotional lines.
 */
export const BOOKING_FORM_NAME = "Free meeting booking";
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.ozirealty.com.au";
const CRM = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export class BookingError extends Error {}

export type BookingInput = {
  start: Date;
  topic: string;
  note: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
};

/** Google Calendar "add" link, so the visitor can save it in one tap. */
function addToGoogle(start: Date, end: Date, title: string, details: string) {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: title, dates: `${f(start)}/${f(end)}`, details })}`;
}

function button(href: string, label: string, color: string) {
  return `<a href="${esc(href)}" style="display:inline-block;background:${color};color:#fff;text-decoration:none;font-weight:bold;padding:10px 16px;border-radius:6px;margin:4px 6px 4px 0">${esc(label)}</a>`;
}

function page(inner: string) {
  return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#13254A;line-height:1.55;max-width:560px">${inner}${SIGNATURE_HTML}</div>`;
}

/**
 * Re-check the slot, create the Google event with a Meet link, store the booking, and
 * email both sides. The calendar event comes first: if Google refuses, nothing is stored
 * and the visitor is told to pick again.
 */
export async function createBooking(
  tenantId: string,
  contactId: string | null,
  b: BookingInput,
  /** Booked by the agent from the Meetings page: any time, any length, no slot check. */
  agent?: { minutes: number },
) {
  if (!agent && !(await slotStillFree(tenantId, b.start))) throw new BookingError("That time has just been taken. Please pick another.");
  const rules = await getRules(tenantId);
  const end = new Date(b.start.getTime() + (agent?.minutes ?? rules.minutes) * 60000);
  const name = `${b.firstName} ${b.lastName}`.trim();
  const token = randomBytes(24).toString("base64url");
  const cancelUrl = `${SITE}/booking/cancel?t=${token}`;

  const event = await createMeeting(tenantId, {
    requestId: randomUUID(),
    summary: agent ? `Meeting: ${name}` : `Free consultation: ${name}`,
    description: `Topic: ${b.topic}\nPhone: ${b.phone}\nEmail: ${b.email}\n\n${b.note}\n\nCancel: ${cancelUrl}`,
    start: b.start,
    end,
    attendeeEmail: b.email,
    attendeeName: name,
  });

  const [row] = await withTenant(tenantId, (tx) =>
    tx
      .insert(bookings)
      .values({
        tenantId,
        contactId,
        startsAt: b.start,
        endsAt: end,
        topic: b.topic,
        note: b.note,
        firstName: b.firstName,
        lastName: b.lastName,
        email: b.email,
        phone: b.phone,
        googleEventId: event.eventId,
        meetUrl: event.meetUrl,
        cancelTokenHash: hash(token),
      })
      .returning({ id: bookings.id }),
  );

  const when = whenLabel(b.start, end);
  const meet = event.meetUrl ?? "";
  const gcal = addToGoogle(b.start, end, "Free consultation with Esi Dor, Ozi Realty", `Google Meet: ${meet}\nCancel: ${cancelUrl}`);

  // Visitor
  await sendPlain(
    b.email,
    agent ? `Meeting with Esi Dor, ${when}` : `Confirmed: your free consultation, ${when}`,
    [
      `Hi ${b.firstName},`,
      "",
      agent ? "Esi has set up a meeting with you." : "Your meeting with Esi is booked.",
      `${when} (Adelaide time)`,
      `Topic: ${b.topic}`,
      meet ? `Join Google Meet: ${meet}` : "",
      "",
      `Add to Google Calendar: ${gcal}`,
      `Need to cancel or change it? ${cancelUrl}`,
      "",
      "Esi Dor | Ozi Realty",
    ].join("\n"),
    ALERT_TO,
    page(
      `<p>Hi ${esc(b.firstName)},</p><p>${agent ? "Esi has set up a meeting with you." : "Your meeting with Esi is booked."}</p>
       <p style="font-size:16px"><b>${esc(when)}</b> (Adelaide time)<br>Topic: ${esc(b.topic)}</p>
       ${meet ? `<p>${button(meet, "Join Google Meet", "#1a73e8")}<br><span style="color:#5B6478;font-size:12px">${esc(meet)}</span></p>` : ""}
       <p>${button(gcal, "Add to Google Calendar", "#13254A")}</p>
       <p>Need to cancel or pick another time? <a href="${esc(cancelUrl)}" style="color:#b3261e;font-weight:bold">Cancel or reschedule</a></p>`,
    ),
  ).catch((e) => console.error("[booking] visitor email failed:", e instanceof Error ? e.message : e));

  // Agent: the whole form
  const rows: [string, string][] = [
    ["Name", name],
    ["Email", b.email],
    ["Phone", b.phone],
    ["Topic", b.topic],
    ["Their note", b.note],
  ];
  await sendPlain(
    ALERT_TO,
    agent ? `Sent: meeting with ${name}, ${when}` : `New booking: ${name}, ${when}`,
    [agent ? `You booked a meeting with ${name}. They have been emailed the Meet link.` : `New meeting booked from the website.`, `${when} (Adelaide time)`, "", ...rows.map(([k, v]) => `${k}: ${v}`), "", meet ? `Google Meet: ${meet}` : "", contactId ? `CRM: ${CRM}/contacts/${contactId}` : "", `Cancel: ${cancelUrl}`].join("\n"),
    b.email,
    page(
      `<p>${agent ? `You booked a meeting with ${esc(name)}. They have been emailed the Meet link.` : "New meeting booked from the website."}</p><p style="font-size:16px"><b>${esc(when)}</b> (Adelaide time)</p>
       <table cellpadding="0" cellspacing="0" style="font-size:14px;margin:8px 0">${rows
         .map(([k, v]) => `<tr><td style="color:#7a6f60;padding:3px 14px 3px 0;vertical-align:top">${k}</td><td style="white-space:pre-wrap">${esc(v)}</td></tr>`)
         .join("")}</table>
       <p>${meet ? button(meet, "Join Google Meet", "#1a73e8") : ""}${contactId ? button(`${CRM}/contacts/${contactId}`, "Open in CRM", "#13254A") : ""}</p>
       <p><a href="${esc(cancelUrl)}" style="color:#b3261e;font-weight:bold">Cancel meeting</a></p>`,
    ),
  ).catch((e) => console.error("[booking] agent email failed:", e instanceof Error ? e.message : e));

  if (agent) await recordHistory(tenantId, contactId, "Meeting booked by Esi", `Esi booked a meeting on ${when} (${b.topic}) and emailed the Google Meet link.${b.note ? `\nNote: ${b.note}` : ""}`, "out");
  return { id: row.id, when, meetUrl: meet || null };
}

/** The booking behind a cancel link, as the public cancel page may show it. */
export async function bookingForToken(tenantId: string, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [b] = await withTenant(tenantId, (tx) =>
    tx
      .select({ startsAt: bookings.startsAt, endsAt: bookings.endsAt, topic: bookings.topic, firstName: bookings.firstName, status: bookings.status })
      .from(bookings)
      .where(eq(bookings.cancelTokenHash, hash(token)))
      .limit(1),
  );
  return b ? { when: whenLabel(b.startsAt, b.endsAt), topic: b.topic, firstName: b.firstName, cancelled: b.status === "cancelled", past: b.startsAt.getTime() < Date.now() } : null;
}

/** Cancel from either email. Idempotent: a second press is a no-op. */
export async function cancelBooking(tenantId: string, token: string, reason: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new BookingError("This link is not valid.");
  return cancelWhere(tenantId, eq(bookings.cancelTokenHash, hash(token)), "visitor", reason);
}

/** Cancel from the Meetings page. The agent must give a reason (owner, 2026-12-04). */
export async function cancelBookingById(tenantId: string, id: string, reason: string) {
  if (reason.trim().length < 3) throw new BookingError("Say why it is cancelled.");
  return cancelWhere(tenantId, eq(bookings.id, id), "agent", reason);
}

async function cancelWhere(tenantId: string, which: ReturnType<typeof eq>, by: "visitor" | "agent", reason: string) {
  const [b] = await withTenant(tenantId, (tx) =>
    tx
      .update(bookings)
      .set({ status: "cancelled", cancelReason: reason.slice(0, 500) || null, cancelledAt: new Date(), cancelledBy: by })
      .where(and(which, eq(bookings.status, "booked")))
      .returning(),
  );
  if (!b) return { already: true };
  if (b.googleEventId) await deleteMeeting(tenantId, b.googleEventId).catch((e) => console.error("[booking] calendar delete failed:", e instanceof Error ? e.message : e));

  const when = whenLabel(b.startsAt, b.endsAt);
  const name = `${b.firstName} ${b.lastName}`.trim();
  await recordHistory(
    tenantId,
    b.contactId,
    `Meeting cancelled by ${by === "agent" ? "Esi" : name}`,
    [`The free consultation on ${when} (${b.topic}) was cancelled by ${by === "agent" ? "the agent" : "the client"}.`, reason.trim() ? `Reason: ${reason.trim()}` : "No reason given."].join("\n"),
    by === "agent" ? "out" : "in",
  );
  const why = reason.trim() ? `Reason: ${reason.trim()}` : "";
  // The agent's reason stays internal (owner, 2026-12-05): the contact's email never shows it.
  const whyForContact = by === "agent" ? "" : why;
  const rebook = `${SITE}/contact#meeting`;
  await sendPlain(
    b.email,
    `Cancelled: your consultation, ${when}`,
    [`Hi ${b.firstName},`, "", `Your meeting with Esi on ${when} is cancelled.`, whyForContact, "", `Book another time: ${rebook}`, "", "Esi Dor | Ozi Realty"].join("\n"),
    ALERT_TO,
    page(`<p>Hi ${esc(b.firstName)},</p><p>Your meeting with Esi on <b>${esc(when)}</b> is cancelled.</p>${whyForContact ? `<p>${esc(whyForContact)}</p>` : ""}<p>${button(rebook, "Book another time", "#0033cc")}</p>`),
  ).catch(() => null);
  await sendPlain(
    ALERT_TO,
    `Cancelled: ${name}, ${when}`,
    [`The meeting with ${name} on ${when} was cancelled. It has been removed from your Google Calendar.`, why].join("\n"),
    b.email,
    page(`<p>The meeting with <b>${esc(name)}</b> on <b>${esc(when)}</b> was cancelled. It has been removed from your Google Calendar.</p>${why ? `<p>${esc(why)}</p>` : ""}`),
  ).catch(() => null);
  return { already: false };
}

/**
 * Write a line into the person's history through the manual adapter, the same path as a
 * typed-up call, so the summarise and rolling-brief rebuild jobs run on it.
 */
async function recordHistory(tenantId: string, contactId: string | null, subject: string, body: string, direction: "in" | "out") {
  if (!contactId) return;
  await ingestThrough("manual", { contactId, channel: "manual", direction, subject, body }, tenantId).catch((e) =>
    console.error("[booking] history write failed:", e instanceof Error ? e.message : e),
  );
}

export const OUTCOMES = {
  went_well: "Went well",
  follow_up: "Follow up",
  not_a_fit: "Not a fit",
  no_show: "No-show",
} as const;
export type Outcome = keyof typeof OUTCOMES;

/** Record what happened in the meeting; saved to their history so the brief rebuilds. */
export async function recordOutcome(tenantId: string, id: string, outcome: Outcome, note: string) {
  const [b] = await withTenant(tenantId, (tx) =>
    tx.update(bookings).set({ outcome, outcomeNote: note.slice(0, 2000) || null, outcomeAt: new Date() }).where(eq(bookings.id, id)).returning(),
  );
  if (!b) throw new BookingError("That meeting no longer exists.");
  await recordHistory(
    tenantId,
    b.contactId,
    `Meeting outcome: ${OUTCOMES[outcome]}`,
    [`Free consultation on ${whenLabel(b.startsAt, b.endsAt)} (${b.topic}). Outcome: ${OUTCOMES[outcome]}.`, note.trim() ? `Notes: ${note.trim()}` : ""].filter(Boolean).join("\n"),
    "out",
  );
  return b;
}
