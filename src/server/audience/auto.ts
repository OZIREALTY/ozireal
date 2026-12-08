import { and, eq, inArray, sql } from "drizzle-orm";
import { db, withTenant } from "@/db";
import { audienceRuns, listings, properties, tenants } from "@/db/schema";
import { findAudience } from "./find";

/**
 * Automatic AI audience reads (owner, 2026-12-08). A property with a live listing gets
 * every client read against it when it is added or its listing is published or
 * re-written, and again every 14 days in the sweep, so people whose enquiries or notes
 * changed are picked up against stock already on the books. Nothing is sent: picks land
 * in `matches` and the agent still starts and approves every email.
 */
const LIVE = ["live", "under_offer"] as const;

/** Start one read for a property, unless it has no live listing or one ran in the last day. */
export async function startAudienceRun(tenantId: string, propertyId: string) {
  const runId = await withTenant(tenantId, async (tx) => {
    const [live] = await tx
      .select({ id: listings.id })
      .from(listings)
      .where(and(eq(listings.propertyId, propertyId), inArray(listings.status, [...LIVE])))
      .limit(1);
    if (!live) return null;
    const [recent] = await tx
      .select({ id: audienceRuns.id })
      .from(audienceRuns)
      .where(and(eq(audienceRuns.propertyId, propertyId), sql`${audienceRuns.createdAt} > now() - interval '20 hours'`, sql`${audienceRuns.status} <> 'failed'`))
      .limit(1);
    if (recent) return null;
    const [run] = await tx.insert(audienceRuns).values({ tenantId, propertyId }).returning({ id: audienceRuns.id });
    return run.id;
  });
  if (!runId) return { skipped: true };
  return findAudience(tenantId, runId);
}

/** Every 14 days: queue a read for every property with a live listing, in every tenant. */
export async function audienceSweep() {
  const { enqueue } = await import("@/server/jobs/queues");
  const ts = await db.select({ id: tenants.id }).from(tenants);
  let queued = 0;
  for (const t of ts) {
    const ps = await withTenant(t.id, (tx) =>
      tx
        .selectDistinct({ id: properties.id })
        .from(properties)
        .innerJoin(listings, eq(listings.propertyId, properties.id))
        .where(inArray(listings.status, [...LIVE])),
    );
    for (const p of ps) if (await enqueue("AudienceForProperty", { tenantId: t.id, entityId: p.id })) queued++;
  }
  return { queued };
}
