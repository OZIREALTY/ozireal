import { Worker, type Job } from "bullmq";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { QUEUE_NAME, getConnection, type JobName, type JobPayload } from "./queues";

/**
 * The worker process (B3.1). Runs beside the web app — `pnpm worker` locally,
 * worker.service on the instance — sharing the schema and the tenant-scoped client
 * but never a Next.js request. §8's whole list of jobs eventually lands here.
 *
 * Handlers hold to three rules:
 *   - idempotent: at-least-once delivery means a handler may run twice; running
 *     twice must equal running once.
 *   - tenant-scoped: every DB touch goes through withTenant(payload.tenantId) —
 *     there is no session here to fall back on.
 *   - honest: a handler whose real work arrives in a later phase says so and
 *     succeeds without side effects. It does NOT fabricate output — a fake summary
 *     poisons the record it lands on, and B4 would build the AI on top of lies.
 */

type Handler = (job: Job<JobPayload, unknown, JobName>) => Promise<unknown>;

const handlers: Record<JobName, Handler> = {
  /**
   * B4: Haiku extracts, Sonnet writes (§9). A TaskOutputError (schema-invalid
   * model output) rides the normal retry train — the next attempt usually parses —
   * and parks in the dead-letter view with the raw response ledgered if it never
   * does. A ClaudeError with retryable=false (bad key, bad request) fails fast
   * for the same five attempts but tells the operator what to actually fix.
   */
  async SummariseInteraction(job) {
    const { summariseInteraction } = await import("@/server/ai/handlers");
    return summariseInteraction(job.data.tenantId, job.data.entityId);
  },
  async RebuildContactIntent(job) {
    const { rebuildContactIntent } = await import("@/server/ai/handlers");
    return rebuildContactIntent(job.data.tenantId, job.data.entityId);
  },
  /** B5: listing → ranked contacts, and the reverse. */
  async MatchContacts(job) {
    const { matchContactsForListing } = await import("@/server/matching/engine");
    return matchContactsForListing(job.data.tenantId, job.data.entityId);
  },
  /** A property still being worked (not sold or archived) against every possible lead. */
  async MatchProperty(job) {
    const { matchContactsForProperty } = await import("@/server/matching/engine");
    return matchContactsForProperty(job.data.tenantId, job.data.entityId);
  },
  /**
   * Nightly: queue a match for every property in every tenant, so new leads are matched
   * against existing stock too. Each MatchProperty job collapses by property id.
   */
  async MatchAllProperties() {
    const { properties, tenants } = await import("@/db/schema");
    const { inArray } = await import("drizzle-orm");
    const { MATCHABLE_PROPERTY_STATUSES } = await import("@/server/matching/engine");
    const { withTenant } = await import("@/db");
    const { enqueue } = await import("./queues");
    const ts = await db.select({ id: tenants.id }).from(tenants);
    let queued = 0;
    for (const t of ts) {
      // Sold and archived stock is never matched, so it is not queued either.
      const ps = await withTenant(t.id, (tx) =>
        tx
          .select({ id: properties.id })
          .from(properties)
          .where(inArray(properties.status, [...MATCHABLE_PROPERTY_STATUSES])),
      );
      for (const p of ps) if (await enqueue("MatchProperty", { tenantId: t.id, entityId: p.id })) queued++;
    }
    return { queued };
  },
  /** Photos to a Red / Amber / Green condition read (2026-11-11). */
  async FindAudience(job) {
    // Read every client and pick who suits the property (2026-11-13).
    const { findAudience } = await import("@/server/audience/find");
    return findAudience(job.data.tenantId, job.data.entityId);
  },
  async DraftMatchEmail(job) {
    // One personal matched-property email into the approval queue (2026-11-12).
    const { draftMatchEmail } = await import("@/server/match-email/draft");
    return draftMatchEmail(job.data.tenantId, job.data.entityId);
  },
  async DraftCampaignBatch(job) {
    // A whole campaign at half price (2026-12-15); small ones and leftovers go live.
    const { draftCampaignBatch } = await import("@/server/match-email/draft");
    return draftCampaignBatch(job.data.tenantId, job.data.entityId, job as unknown as Parameters<typeof draftCampaignBatch>[2]);
  },
  async RunBuildingCheck(job) {
    const { runBuildingCheck } = await import("@/server/building-check/run");
    return runBuildingCheck(job.data.tenantId, job.data.entityId);
  },
  async MatchListings(job) {
    const { matchListingsForContact } = await import("@/server/matching/engine");
    return matchListingsForContact(job.data.tenantId, job.data.entityId);
  },
  async EmbedListing(job) {
    const { embedListing } = await import("@/server/ai/embed");
    const result = await embedListing(job.data.tenantId, job.data.entityId);
    // The listing now has fresh copy (and maybe a vector): re-match its property.
    const { listings } = await import("@/db/schema");
    const { withTenant } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { enqueue } = await import("./queues");
    const [l] = await withTenant(job.data.tenantId, (tx) =>
      tx.select({ propertyId: listings.propertyId }).from(listings).where(eq(listings.id, job.data.entityId)).limit(1),
    );
    if (l) await enqueue("MatchProperty", { tenantId: job.data.tenantId, entityId: l.propertyId });
    return result;
  },
  async EmbedContactPreferences(job) {
    const { embedContactPreferences } = await import("@/server/ai/embed");
    const { enqueue } = await import("./queues");
    const result = await embedContactPreferences(job.data.tenantId, job.data.entityId);
    // Preferences changed: match this lead against all stock still being worked.
    await enqueue("MatchListings", { tenantId: job.data.tenantId, entityId: job.data.entityId });
    return result;
  },
  async DailyBrief(job) {
    return { pending: "B7", tenantId: job.data.tenantId };
  },
  /** Fixed-template notices for a new website enquiry — no AI, no marketing. */
  /** Replies to sent emails, from the agency Gmail (option A, 2026-11-20). */
  async CheckReplies() {
    const { checkReplies } = await import("@/server/outbound/replies");
    return checkReplies();
  },
  async SyncSearchConsole() {
    const { syncSearchConsole } = await import("@/server/seo/search-console");
    return syncSearchConsole();
  },
  async GmailContactsCheck(job) {
    const g = await import("@/server/gcontacts/check");
    if (job.data.entityId !== "auto") return g.runCheck(job.data.tenantId, job.data.entityId);
    // Every Monday 7 am; runs every second week, only where Google Contacts is connected.
    const { db } = await import("@/db");
    const { tenants } = await import("@/db/schema");
    const { getSecret } = await import("@/server/secrets");
    const out: Record<string, unknown> = {};
    for (const t of await db.select({ id: tenants.id }).from(tenants)) {
      if (!(await getSecret(t.id, "GOOGLE_CONTACTS_REFRESH_TOKEN"))) continue;
      if (!(await g.dueForAuto(t.id))) {
        out[t.id] = "off week";
        continue;
      }
      const run = await g.startRun(t.id, "auto");
      out[t.id] = run ? await g.runCheck(t.id, run).catch((e) => String(e)) : "already running";
    }
    return out;
  },
  async InboxScan(job) {
    const t = await import("@/server/gmail/triage");
    return job.data.entityId === "all" ? t.scanAllInboxes() : t.scanInbox(job.data.entityId);
  },
  async SocialMetrics() {
    const { collectSocialMetrics } = await import("@/server/social/metrics");
    return collectSocialMetrics();
  },
  async PublishSocial() {
    const { publishDue } = await import("@/server/social/publish");
    return publishDue();
  },
  async DesignSocialImage(job) {
    const { designSocialImage } = await import("@/server/social/design");
    return designSocialImage(job.data.tenantId, job.data.entityId, job.attemptsMade + 1 >= (job.opts.attempts ?? 1));
  },
  async RefreshSuburbPrices() {
    const { refreshValuerGeneral } = await import("@/server/suburbs/vg-refresh");
    return refreshValuerGeneral();
  },
  async NotifyEnquiry(job) {
    const { notifyEnquiry } = await import("@/server/outbound/notices");
    return notifyEnquiry(job.data.tenantId, job.data.entityId);
  },
};

export function startWorker() {
  /**
   * The nightly sweep as a BullMQ job scheduler (CLAUDE.md §8: repeatable jobs, no cron).
   * Upserted on every boot, so the schedule lives in code and survives restarts.
   */
  void (async () => {
    try {
      const { getQueue } = await import("./queues");
      await getQueue().upsertJobScheduler(
        "MatchAllProperties",
        { pattern: "0 30 2 * * *", tz: "Australia/Adelaide" },
        { name: "MatchAllProperties", data: { tenantId: "all", entityId: "all" } },
      );
      await getQueue().upsertJobScheduler(
        "CheckReplies",
        { every: 5 * 60_000 },
        { name: "CheckReplies", data: { tenantId: "all", entityId: "all" } },
      );
      await getQueue().upsertJobScheduler(
        "SyncSearchConsole",
        { pattern: "0 15 6 * * *", tz: "Australia/Adelaide" },
        { name: "SyncSearchConsole", data: { tenantId: "all", entityId: "all" } },
      );
      await getQueue().upsertJobScheduler(
        "GmailContactsCheck",
        { pattern: "0 0 7 * * 1", tz: "Australia/Adelaide" },
        { name: "GmailContactsCheck", data: { tenantId: "all", entityId: "auto" } },
      );
      await getQueue().upsertJobScheduler(
        "SocialMetrics",
        { pattern: "0 45 2 * * *", tz: "Australia/Adelaide" },
        { name: "SocialMetrics", data: { tenantId: "all", entityId: "all" } },
      );
      await getQueue().upsertJobScheduler(
        "PublishSocial",
        { every: 5 * 60_000 },
        { name: "PublishSocial", data: { tenantId: "all", entityId: "all" } },
      );
      // Mondays 6:30 am: the weekly inbox scan (owner chose weekly, 2026-12-16).
      await getQueue().upsertJobScheduler(
        "InboxScan",
        { pattern: "0 30 6 * * 1", tz: "Australia/Adelaide" },
        { name: "InboxScan", data: { tenantId: "all", entityId: "all" } },
      );
      // Mondays 5 am: pick up a new Valuer-General quarter if one has been published.
      await getQueue().upsertJobScheduler(
        "RefreshSuburbPrices",
        { pattern: "0 0 5 * * 1", tz: "Australia/Adelaide" },
        { name: "RefreshSuburbPrices", data: { tenantId: "all", entityId: "all" } },
      );
    } catch (e) {
      console.error("[worker] could not schedule the nightly match:", e instanceof Error ? e.message : e);
    }
  })();

  const worker = new Worker<JobPayload, unknown, JobName>(
    QUEUE_NAME,
    async (job) => {
      const handler = handlers[job.name];
      if (!handler) throw new Error(`No handler for job '${job.name}'`);
      return handler(job);
    },
    {
      connection: getConnection(),
      concurrency: 5,
    },
  );

  worker.on("completed", (job) => {
    console.log(`[worker] ${job.name}(${job.data.entityId}) done`);
  });
  worker.on("failed", (job, err) => {
    console.error(
      `[worker] ${job?.name}(${job?.data.entityId}) attempt ${job?.attemptsMade} failed: ${err.message}`,
    );
  });

  return worker;
}

/** `pnpm worker` runs this file directly. */
if (process.argv[1]?.replace(/\\/g, "/").endsWith("jobs/worker.ts")) {
  // A worker with no database is useless; fail at boot, not mid-job.
  db.execute(sql`select 1`)
    .then(() => {
      const w = startWorker();
      console.log(`[worker] listening on queue '${QUEUE_NAME}'`);
      const stop = async () => {
        await w.close();
        process.exit(0);
      };
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
    })
    .catch((e) => {
      console.error("[worker] database unreachable at boot:", e.message);
      process.exit(1);
    });
}
