import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { query } from "@/db";
import { approvalItems, calendarEvents, todayCardPrefs, campaigns, contacts, interactions, notCorrected, tasks } from "@/db/schema";

/**
 * The mobile Today screen (owner's request, 2026-11-19): what needs the agent now, from
 * live rows. Next appointment, four counts, and one "do now" list: new enquiries, emails
 * waiting for approval (per batch), and tasks overdue or due today.
 */

export type TodayEnquiry = { kind: "enquiry"; id: string; contactId: string; name: string; phone: string | null; subject: string; at: Date };
export type TodayBatch = { kind: "emails"; campaignId: string; propertyId: string | null; name: string; count: number; href: string };
export type TodayTask = { kind: "task"; id: string; title: string; priority: number; dueAt: Date | null; overdue: boolean; contactId: string | null; name: string | null; phone: string | null };

/** A website meeting on Today (owner, 2026-12-05): soon, needs an outcome, or just booked. */
export type TodayMeeting = {
  kind: "meeting";
  id: string;
  contactId: string | null;
  name: string;
  topic: string;
  note: string;
  startsAt: Date;
  meetUrl: string | null;
  state: "soon" | "outcome" | "new";
};

export async function getToday() {
  // Adelaide day boundaries, computed in the database so DST is right.
  return query(async (tx) => {
    const [bounds] = await tx.execute<{ start: Date; end: Date }>(sql`
      select (date_trunc('day', now() at time zone 'Australia/Adelaide') at time zone 'Australia/Adelaide') as start,
             ((date_trunc('day', now() at time zone 'Australia/Adelaide') + interval '1 day') at time zone 'Australia/Adelaide') as end`);
    const end = new Date(bounds.end);

    const [next] = await tx
      .select({
        id: calendarEvents.id,
        title: calendarEvents.title,
        startsAt: calendarEvents.startsAt,
        contactId: calendarEvents.contactId,
        name: sql<string | null>`(select c.first_name || ' ' || c.last_name from contacts c where c.id = ${calendarEvents.contactId})`,
        phone: sql<string | null>`(select c.phone_raw from contacts c where c.id = ${calendarEvents.contactId})`,
      })
      .from(calendarEvents)
      .where(and(gte(calendarEvents.startsAt, sql`now() - interval '30 minutes'`), lte(calendarEvents.startsAt, sql`now() + interval '2 days'`), sql`${calendarEvents.cancelledAt} is null`))
      .orderBy(asc(calendarEvents.startsAt))
      .limit(1)
      .catch(() => []);

    // New enquiries: inbound from forms, email, SMS, portals or social in the last 3 days.
    const enq = await tx
      .select({
        id: interactions.id,
        contactId: interactions.contactId,
        first: contacts.firstName,
        last: contacts.lastName,
        phone: contacts.phoneRaw,
        subject: interactions.subject,
        body: interactions.body,
        at: interactions.occurredAt,
      })
      .from(interactions)
      .innerJoin(contacts, eq(contacts.id, interactions.contactId))
      .where(
        and(
          eq(interactions.direction, "in"),
          inArray(interactions.channel, ["web_form", "email", "sms", "portal", "social"]),
          gte(interactions.occurredAt, sql`now() - interval '3 days'`),
          isNull(interactions.tombstonedAt),
          notCorrected,
          isNull(contacts.tombstonedAt),
        ),
      )
      .orderBy(desc(interactions.occurredAt))
      .limit(8);
    const seen = new Set<string>();
    const enquiries: TodayEnquiry[] = [];
    for (const e of enq) {
      if (seen.has(e.contactId)) continue;
      seen.add(e.contactId);
      const subject = (e.subject ?? "").replace(/^Website enquiry\s*[—-]\s*/i, "") || (e.body ?? "").slice(0, 90);
      enquiries.push({ kind: "enquiry", id: e.id, contactId: e.contactId, name: `${e.first} ${e.last}`.trim(), phone: e.phone, subject, at: e.at });
    }

    const batchesRaw = await tx
      .select({
        campaignId: approvalItems.campaignId,
        propertyId: campaigns.propertyId,
        // A message outside a batch is approved on that person's page (2026-11-20).
        contactId: sql<string | null>`case when ${approvalItems.campaignId} is null then ${approvalItems.contactId} end`,
        name: sql<string | null>`coalesce(${campaigns.name}, (select 'Message to ' || c.first_name || ' ' || c.last_name from contacts c where c.id = ${approvalItems.contactId}))`,
        count: sql<number>`count(*)::int`,
      })
      .from(approvalItems)
      .leftJoin(campaigns, eq(campaigns.id, approvalItems.campaignId))
      .where(eq(approvalItems.status, "pending"))
      .groupBy(approvalItems.campaignId, campaigns.propertyId, campaigns.name, sql`3`, sql`4`);
    const batches: TodayBatch[] = batchesRaw.map((b) => ({
      kind: "emails",
      campaignId: b.campaignId ?? `single-${b.contactId}`,
      href: b.campaignId ? `/campaigns/${b.campaignId}/review` : b.contactId ? `/contacts/${b.contactId}#waiting` : "/campaigns",
      propertyId: b.propertyId,
      name: (b.name ?? "Messages to approve").replace(/^Matched buyers:\s*/, ""),
      count: b.count,
    }));

    // A task names a contact in its title but was not linked to one ("Follow up with
    // Navjot Kaur"): link it to the contact whose full name appears in it (owner, 2026-12-08).
    const cid = sql<string | null>`coalesce(${tasks.contactId}, (select c.id from contacts c where length(c.first_name) > 1 and coalesce(c.last_name, '') <> '' and position(lower(c.first_name || ' ' || c.last_name) in lower(${tasks.title})) > 0 order by length(c.first_name || c.last_name) desc limit 1))`;
    const due = await tx
      .select({
        id: tasks.id,
        title: tasks.title,
        priority: tasks.priority,
        dueAt: tasks.dueAt,
        contactId: cid,
        name: sql<string | null>`(select c.first_name || ' ' || c.last_name from contacts c where c.id = ${cid})`,
        phone: sql<string | null>`(select c.phone_raw from contacts c where c.id = ${cid})`,
      })
      .from(tasks)
      .where(and(eq(tasks.status, "open"), lte(tasks.dueAt, end)))
      .orderBy(asc(tasks.priority), asc(tasks.dueAt))
      .limit(30);
    const now = Date.now();
    const start = new Date(bounds.start).getTime();
    const taskItems: TodayTask[] = due.map((t) => ({
      kind: "task",
      ...t,
      overdue: !!t.dueAt && t.dueAt.getTime() < start,
    }));
    void now;

    // Meetings: today and tomorrow (Join), past without an outcome (last 14 days), and
    // bookings made in the last 2 days that are further out.
    const mrows = await tx.execute<{ id: string; contact_id: string | null; first_name: string; last_name: string; topic: string; note: string; starts_at: Date; ends_at: Date; meet_url: string | null; created_at: Date; outcome: string | null }>(sql`
      select id, contact_id, first_name, last_name, topic, note, starts_at, ends_at, meet_url, created_at, outcome
      from bookings
      where status = 'booked'
        and (starts_at between now() - interval '14 days' and ${new Date(end.getTime() + 86400_000).toISOString()}::timestamptz or created_at > now() - interval '2 days')
      order by starts_at`);
    const meetings: TodayMeeting[] = [];
    for (const m of mrows) {
      const startsAt = new Date(m.starts_at), endsAt = new Date(m.ends_at);
      const past = endsAt.getTime() < Date.now();
      const state: TodayMeeting["state"] | null = past
        ? (m.outcome ? null : "outcome")
        : startsAt.getTime() < end.getTime() + 86400_000
          ? "soon"
          : new Date(m.created_at).getTime() > Date.now() - 2 * 86400_000
            ? "new"
            : null;
      if (!state) continue;
      meetings.push({ kind: "meeting", id: m.id, contactId: m.contact_id, name: `${m.first_name} ${m.last_name}`.trim(), topic: m.topic, note: m.note, startsAt, meetUrl: m.meet_url, state });
    }
    const meetingsToday = meetings.filter((m) => m.state === "soon" && m.startsAt.getTime() < end.getTime()).length;
    const nextMeeting = meetings.find((m) => m.state === "soon" && m.startsAt.getTime() > Date.now() - 30 * 60000 && m.startsAt.getTime() < Date.now() + 86400_000) ?? null;

    const pendingEmails = batches.reduce((n, b) => n + b.count, 0);
    const prefs = (await tx.select().from(todayCardPrefs)).map((p) => ({ key: p.key, pinned: p.pinned, hidden: p.hidden, snoozedUntil: p.snoozedUntil?.toISOString() ?? null }));
    return {
      prefs,
      next: next ?? null,
      nextMeeting,
      counts: {
        enquiries: enquiries.length,
        emails: pendingEmails,
        overdue: taskItems.filter((t) => t.overdue).length,
        today: taskItems.filter((t) => !t.overdue).length,
        meetings: meetingsToday,
      },
      items: [...meetings.filter((m) => m.state === "soon"), ...enquiries, ...meetings.filter((m) => m.state !== "soon"), ...batches, ...taskItems.filter((t) => t.overdue), ...taskItems.filter((t) => !t.overdue)] as (TodayEnquiry | TodayBatch | TodayTask | TodayMeeting)[],
    };
  });
}
