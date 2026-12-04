import { desc, sql } from "drizzle-orm";
import { query } from "@/db";
import { bookings } from "@/db/schema";

/**
 * Website meetings for the Meetings page (2026-12-04): each booking with the person's
 * profile link, whether they were already known, how many times they have booked, and
 * the one-line start of their rolling brief.
 */
export async function getMeetings() {
  return query((tx) =>
    tx
      .select({
        id: bookings.id,
        contactId: bookings.contactId,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        topic: bookings.topic,
        note: bookings.note,
        firstName: bookings.firstName,
        lastName: bookings.lastName,
        email: bookings.email,
        phone: bookings.phone,
        meetUrl: bookings.meetUrl,
        status: bookings.status,
        cancelledBy: bookings.cancelledBy,
        cancelReason: bookings.cancelReason,
        cancelledAt: bookings.cancelledAt,
        outcome: bookings.outcome,
        outcomeNote: bookings.outcomeNote,
        createdAt: bookings.createdAt,
        /** Earlier bookings by the same person: "Booked before". */
        priorBookings: sql<number>`(select count(*)::int from bookings b2 where b2.contact_id = ${bookings.contactId} and b2.created_at < ${bookings.createdAt})`,
        /** Known before this booking: any history older than the booking itself. */
        knownBefore: sql<boolean>`exists (select 1 from interactions i where i.contact_id = ${bookings.contactId} and i.occurred_at < ${bookings.createdAt} - interval '1 minute')`,
        brief: sql<string | null>`(select ci.rolling_brief from contact_intent ci where ci.contact_id = ${bookings.contactId})`,
      })
      .from(bookings)
      .orderBy(desc(bookings.startsAt)),
  );
}

export type Meeting = Awaited<ReturnType<typeof getMeetings>>[number];
