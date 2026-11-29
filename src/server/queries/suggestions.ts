import { and, desc, eq, or, sql } from "drizzle-orm";
import { query } from "@/db";
import { confirmItems, contacts, gmailContactItems, interactions, mergeReviews } from "@/db/schema";

/**
 * AI suggestions shown on the page they belong to (owner-approved preview, 2026-11-29).
 * The confirm queue stays the full list; these are slices of it. Rule 5 is unchanged:
 * nothing here is written until the owner presses Confirm.
 */
export type StripItem = {
  id: string;
  kind: string;
  summary: string;
  after: string | null;
  contactId: string;
  contactName: string;
  from: string | null;
};

export async function getPendingSuggestions(opts: { contactId?: string; kind?: string; limit?: number }) {
  return query(async (tx) => {
    const where = [eq(confirmItems.status, "pending")];
    if (opts.contactId) where.push(eq(confirmItems.contactId, opts.contactId));
    if (opts.kind) where.push(eq(confirmItems.kind, opts.kind as typeof confirmItems.kind._.data));
    const rows = await tx
      .select({
        id: confirmItems.id,
        kind: confirmItems.kind,
        summary: confirmItems.summary,
        after: confirmItems.afterText,
        contactId: confirmItems.contactId,
        contactName: sql<string>`trim(coalesce(${contacts.firstName},'') || ' ' || coalesce(${contacts.lastName},''))`,
        from: sql<string | null>`coalesce(${interactions.subject}, left(${interactions.body}, 90))`,
      })
      .from(confirmItems)
      .innerJoin(contacts, eq(contacts.id, confirmItems.contactId))
      .leftJoin(interactions, eq(interactions.id, confirmItems.sourceInteractionId))
      .where(and(...where))
      .orderBy(desc(confirmItems.createdAt))
      .limit(opts.limit ?? 20);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(confirmItems)
      .where(and(...where));
    return { items: rows as StripItem[], total: n };
  });
}

/** Open duplicates involving one contact. */
export async function getContactMerges(contactId: string) {
  return query(async (tx) => {
    const rows = await tx
      .select({ id: mergeReviews.id, a: mergeReviews.contactAId, b: mergeReviews.contactBId, matchedOn: mergeReviews.matchedOn })
      .from(mergeReviews)
      .where(and(eq(mergeReviews.status, "open"), or(eq(mergeReviews.contactAId, contactId), eq(mergeReviews.contactBId, contactId))));
    const out: { id: string; otherId: string; otherName: string; matchedOn: string }[] = [];
    for (const r of rows) {
      const otherId = r.a === contactId ? r.b : r.a;
      const [o] = await tx
        .select({ name: sql<string>`trim(coalesce(${contacts.firstName},'') || ' ' || coalesce(${contacts.lastName},''))` })
        .from(contacts)
        .where(eq(contacts.id, otherId));
      out.push({ id: r.id, otherId, otherName: o?.name || "Another contact", matchedOn: r.matchedOn ?? "" });
    }
    return out;
  });
}

/** One-line totals for the Contacts list. */
export async function getContactSuggestionCounts() {
  return query(async (tx) => {
    const [m] = await tx.select({ n: sql<number>`count(*)::int` }).from(mergeReviews).where(eq(mergeReviews.status, "open"));
    const [g] = await tx.select({ n: sql<number>`count(*)::int` }).from(gmailContactItems).where(eq(gmailContactItems.status, "open"));
    const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(confirmItems).where(eq(confirmItems.status, "pending"));
    return { merges: m.n, gmail: g.n, confirms: c.n };
  });
}

/** Waiting suggestions per contact, for the ✦ badge and the "Has suggestions" filter. */
export async function getSuggestionCountsByContact(): Promise<Record<string, number>> {
  return query(async (tx) => {
    const rows = await tx.execute<{ id: string; n: number }>(sql`
      select id, count(*)::int n from (
        select contact_id id from confirm_items where status = 'pending'
        union all select contact_a_id from merge_reviews where status = 'open'
        union all select contact_b_id from merge_reviews where status = 'open'
      ) x group by id`);
    return Object.fromEntries(rows.map((r) => [r.id, r.n]));
  });
}
