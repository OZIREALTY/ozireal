import { and, asc, desc, eq, sql } from "drizzle-orm";
import { currentTenantId, query } from "@/db";
import { inboxItems } from "@/db/schema";

/** Open suggestions from the weekly inbox scan: high priority and nearest deadline first. */
export async function getInboxSuggestions(limit = 8) {
  const [rows, last] = await Promise.all([
    query(async (tx) => {
      const where = and(eq(inboxItems.relevant, true), eq(inboxItems.status, "open"));
      const items = await tx
        .select()
        .from(inboxItems)
        .where(where)
        .orderBy(sql`case when ${inboxItems.priority} = 'high' then 0 else 1 end`, asc(sql`coalesce(${inboxItems.dueDate}, '9999-12-31')`), desc(inboxItems.receivedAt))
        .limit(limit);
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(inboxItems).where(where);
      return { items, total: n };
    }),
    currentTenantId().then(async (t) => (await import("@/server/gmail/triage")).lastInboxScan(t)),
  ]);
  return { ...rows, last };
}
export type InboxSuggestion = Awaited<ReturnType<typeof getInboxSuggestions>>["items"][number];
