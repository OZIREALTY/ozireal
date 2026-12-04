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
        priorBookings: sql<number>`(select count(*)::int from bookings b2 where b2.contact_id = bookings.contact_id and b2.created_at < bookings.created_at)`,
        /** Known before this booking: any history older than the booking itself. */
        knownBefore: sql<boolean>`exists (select 1 from interactions i where i.contact_id = bookings.contact_id and i.occurred_at < bookings.created_at - interval '1 minute')`,
        brief: sql<string | null>`(select ci.rolling_brief from contact_intent ci where ci.contact_id = bookings.contact_id)`,
      })
      .from(bookings)
      .orderBy(desc(bookings.startsAt)),
  );
}

export type Meeting = Awaited<ReturnType<typeof getMeetings>>[number];

/** For the Today page's My meetings box: booked meetings this week, and past ones with no outcome. */
export async function meetingCounts() {
  return query(async (tx) => {
    const [r] = await tx.execute<{ week: number; outcome: number }>(sql`
      select
        count(*) filter (where status = 'booked' and starts_at >= now() and starts_at < now() + interval '7 days')::int as week,
        count(*) filter (where status = 'booked' and ends_at < now() and outcome is null)::int as outcome
      from bookings`);
    return { week: Number(r?.week ?? 0), outcome: Number(r?.outcome ?? 0) };
  });
}
