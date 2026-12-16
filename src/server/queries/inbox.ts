import { and, desc, eq, or, sql } from "drizzle-orm";
import { currentTenantId, query } from "@/db";
import { inboxBlockedSenders, inboxItems } from "@/db/schema";

/**
 * The "From inbox" tab (owner-approved preview, 2026-12-16): every relevant suggestion
 * that is open or snoozed, plus what was done in the last 14 days and ignored in the
 * last 60, so the tab's Show filter can switch views without another trip.
 */
export async function getInboxTab() {
  const since14 = new Date(Date.now() - 14 * 864e5);
  const since60 = new Date(Date.now() - 60 * 864e5);
  const [rows, last] = await Promise.all([
    query(async (tx) => {
      const items = await tx
        .select({
          id: inboxItems.id,
          kind: inboxItems.kind,
          priority: inboxItems.priority,
          title: inboxItems.title,
          reason: inboxItems.reason,
          fromName: inboxItems.fromName,
          fromEmail: inboxItems.fromEmail,
          subject: inboxItems.subject,
          receivedAt: inboxItems.receivedAt,
          dueDate: inboxItems.dueDate,
          starred: inboxItems.starred,
          attachments: inboxItems.attachments,
          contactId: inboxItems.contactId,
          taskId: inboxItems.taskId,
          status: inboxItems.status,
          snoozedUntil: inboxItems.snoozedUntil,
          decidedAt: inboxItems.decidedAt,
          messageId: inboxItems.messageId,
        })
        .from(inboxItems)
        .where(
          and(
            eq(inboxItems.relevant, true),
            or(
              eq(inboxItems.status, "open"),
              and(eq(inboxItems.status, "done"), sql`coalesce(${inboxItems.decidedAt}, ${inboxItems.createdAt}) > ${since14.toISOString()}::timestamptz`),
              and(eq(inboxItems.status, "ignored"), sql`coalesce(${inboxItems.decidedAt}, ${inboxItems.createdAt}) > ${since60.toISOString()}::timestamptz`),
            ),
          ),
        )
        .orderBy(desc(inboxItems.receivedAt))
        .limit(400);
      const blocked = await tx.select({ email: inboxBlockedSenders.email }).from(inboxBlockedSenders).orderBy(inboxBlockedSenders.email);
      return { items, blocked: blocked.map((b) => b.email) };
    }),
    currentTenantId().then(async (t) => (await import("@/server/gmail/triage")).lastInboxScan(t)),
  ]);
  return { ...rows, lastAt: last?.at ?? null, lastError: last?.error ?? null };
}
export type InboxTab = Awaited<ReturnType<typeof getInboxTab>>;
export type InboxRow = InboxTab["items"][number];
