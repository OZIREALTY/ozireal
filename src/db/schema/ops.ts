import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  boolean,
  numeric,
  jsonb,
  pgEnum,
  index,
  uniqueIndex,
  date,
  real,
  primaryKey,
} from "drizzle-orm/pg-core";
import { tenants, users } from "./tenancy";
import { contacts, interactions } from "./contacts";
import { listings } from "./stock";

/**
 * The assistant layer, content surfaces, and operations.
 */

/* ------------------------------------------------------- assistant layer */

export const taskStatus = pgEnum("task_status", ["open", "done", "cancelled"]);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    contactId: uuid("contact_id").references(() => contacts.id, {
      onDelete: "cascade",
    }),
    listingId: uuid("listing_id").references(() => listings.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    /** Free-text notes (0033). */
    details: text("details"),
    /** A free-text link when it is not a contact or property: "Accountant", "Office" (0033). */
    otherLabel: text("other_label"),
    /** 1 High, 2 Normal, 3 Low (0038). */
    priority: integer("priority").notNull().default(2),
    /** Hand order inside a priority column on the board (0039); null = not arranged. */
    sortOrder: integer("sort_order"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    status: taskStatus("status").notNull().default("open"),
    /** What produced it - usually a voice note or an email, via the confirm queue. */
    sourceInteractionId: uuid("source_interaction_id").references(
      () => interactions.id,
      { onDelete: "set null" },
    ),
    sourceLabel: text("source_label"),
    assignedToUserId: uuid("assigned_to_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tasks_tenant_status_due_idx").on(t.tenantId, t.status, t.dueAt),
    index("tasks_contact_idx").on(t.contactId),
  ],
);

export const calendarProvider = pgEnum("calendar_provider", [
  "google",
  "outlook",
  "ozirealty",
]);
export const calendarKind = pgEnum("calendar_kind", [
  "inspection",
  "appraisal",
  "meeting",
  "settlement",
  "personal",
]);

export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),

    provider: calendarProvider("provider").notNull(),
    /** The event id in Google or Graph, so we recognise our own writes on the way back. */
    externalId: text("external_id"),
    /**
     * Whether WE created it. The external calendar stays the source of truth for
     * anything it owns: we never edit or delete an event we did not create.
     */
    ourWrite: boolean("our_write").notNull().default(false),

    title: text("title").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    kind: calendarKind("kind"),

    contactId: uuid("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    listingId: uuid("listing_id").references(() => listings.id, {
      onDelete: "set null",
    }),

    /** Incremental sync only - never a scheduled full re-list. */
    syncToken: text("sync_token"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("calendar_events_external_uq").on(t.provider, t.externalId),
    index("calendar_events_tenant_start_idx").on(t.tenantId, t.startsAt),
  ],
);

export const voiceStatus = pgEnum("voice_status", [
  "uploaded",
  "processing",
  "transcribed",
  "confirmed",
  "failed",
]);

export const voiceNotes = pgTable(
  "voice_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    contactId: uuid("contact_id").references(() => contacts.id, {
      onDelete: "set null",
    }),
    s3Key: text("s3_key").notNull(),
    durationSeconds: integer("duration_seconds"),
    transcript: text("transcript"),
    transcribedAt: timestamp("transcribed_at", { withTimezone: true }),
    status: voiceStatus("status").notNull().default("uploaded"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("voice_notes_tenant_idx").on(t.tenantId, t.recordedAt)],
);

/* --------------------------------------------------------- content & site */

export const publishStatus = pgEnum("publish_status", [
  "draft",
  "in_approval",
  "published",
  "archived",
  /** A social version being sent right now (0048): claimed so it posts once. */
  "posting",
]);

/** One block of a post body (0035): paragraph, heading or bullet list. */
export type BlogBlock = { t: "p" | "h2" | "h3" | "ul"; text?: string; items?: string[] };

export const blogPosts = pgTable(
  "blog_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    status: publishStatus("status").notNull().default("draft"),
    /** 0035, the CRM blog editor (2026-11-25). */
    wixSlug: text("wix_slug"),
    seoTitle: text("seo_title"),
    description: text("description").notNull().default(""),
    targetSearch: text("target_search"),
    author: text("author").notNull().default("Esi Dor"),
    coverUrl: text("cover_url"),
    coverAlt: text("cover_alt").notNull().default(""),
    /** "Name / Pixabay" for a stock cover; empty for the owner's own photo. */
    coverCredit: text("cover_credit").notNull().default(""),
    blocks: jsonb("blocks").$type<BlogBlock[]>().notNull().default([]),
    firstPublishedAt: timestamp("first_published_at", { withTimezone: true }),
    aiGenerated: boolean("ai_generated").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    wordCount: integer("word_count"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Rollup, refreshed by a job - same reasoning as listings.views7d. */
    views30d: integer("views_30d").notNull().default(0),
    /** The original Wix address, kept so the redirect map stays verifiable. */
    legacyUrl: text("legacy_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("blog_posts_slug_uq").on(t.tenantId, t.slug)],
);

export const socialNetwork = pgEnum("social_network", [
  "instagram",
  "facebook",
  "linkedin",
  "google_business",
]);

export const socialPosts = pgTable(
  "social_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    network: socialNetwork("network").notNull(),
    status: publishStatus("status").notNull().default("draft"),
    body: text("body").notNull(),
    listingId: uuid("listing_id").references(() => listings.id, {
      onDelete: "set null",
    }),
    engagement: integer("engagement").notNull().default(0),
    /** One idea → one version per network, sharing a group (0045). */
    groupId: uuid("group_id"),
    idea: text("idea"),
    headline: text("headline"),
    style: text("style"),
    tone: text("tone"),
    /** What the picture should show, written with the post. */
    imageIdea: text("image_idea"),
    /** The picture Claude designed for this version (0046): a /media PNG, null until drawn. */
    imageUrl: text("image_url"),
    /** The photo inside the design: a listing photo or a stock photo copied to our storage. */
    photoUrl: text("photo_url"),
    /** "Name / Pixabay" or "Name / Pexels" when the photo is stock. */
    imageCredit: text("image_credit"),
    /** designing | ready | failed */
    imageStatus: text("image_status"),
    /** The agency page this post was made from, e.g. /blog/slug (0047). */
    sourceUrl: text("source_url"),
    /** Link to the live post, and why it did not post (0048). */
    publishedUrl: text("published_url"),
    publishError: text("publish_error"),
    /** The network's own id for the post, its reach, and when they were read (0049). */
    externalId: text("external_id"),
    reach: integer("reach"),
    metricsAt: timestamp("metrics_at", { withTimezone: true }),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("social_posts_tenant_status_idx").on(t.tenantId, t.status)],
);

export const seoSeverity = pgEnum("seo_severity", ["critical", "warning", "info"]);
export const seoIssueStatus = pgEnum("seo_issue_status", [
  "open",
  "accepted",
  "dismissed",
  "resolved",
]);

/** The SEO agent proposes; a human applies. There is no deploy path from this table. */
export const seoIssues = pgTable(
  "seo_issues",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    severity: seoSeverity("severity").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull(),
    proposal: text("proposal").notNull(),
    affectedCount: integer("affected_count").notNull().default(0),
    status: seoIssueStatus("status").notNull().default("open"),
    crawledAt: timestamp("crawled_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("seo_issues_tenant_status_idx").on(t.tenantId, t.status)],
);

export const redirectStatus = pgEnum("redirect_status", [
  "mapped",
  "undecided",
  "blocked",
]);

/** The Wix cutover map. Every legacy URL needs a destination before the switch. */
export const redirects = pgTable(
  "redirects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    fromPath: text("from_path").notNull(),
    toPath: text("to_path"),
    status: redirectStatus("status").notNull().default("undecided"),
    note: text("note"),
  },
  (t) => [uniqueIndex("redirects_from_uq").on(t.tenantId, t.fromPath)],
);

export const suburbPages = pgTable(
  "suburb_pages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    suburbName: text("suburb_name").notNull(),
    marketCopy: text("market_copy"),
    status: publishStatus("status").notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("suburb_pages_uq").on(t.tenantId, t.suburbName)],
);

/* ---------------------------------------------------------------- ops */

/**
 * Every AI generation, logged. Model, prompt hash, tokens, cost, latency and the
 * record it relates to. Per-tenant cost visibility is a launch requirement, not a
 * later addition (rule 7).
 */
export const aiGenerations = pgTable(
  "ai_generations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),

    task: text("task").notNull(),
    model: text("model").notNull(),
    /** So a change in instructions is traceable without storing the prompt itself. */
    promptHash: text("prompt_hash"),

    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
    costAud: numeric("cost_aud", { precision: 10, scale: 6 }).notNull().default("0"),
    latencyMs: integer("latency_ms"),

    /** What caused the spend, so cost can be attributed to a record not just a day. */
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),

    succeeded: boolean("succeeded").notNull().default(true),
    /** Kept on schema-validation failure - you need it for prompt tuning (§9). */
    rawResponse: text("raw_response"),

    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_generations_tenant_created_idx").on(t.tenantId, t.createdAt),
    index("ai_generations_task_idx").on(t.tenantId, t.task),
    index("ai_generations_entity_idx").on(t.entityType, t.entityId),
  ],
);

export const auditKind = pgEnum("audit_kind", [
  "approve",
  "reject",
  "edit",
  "merge",
  "publish",
  "commit",
  "login",
  "block",
]);

/**
 * What a person did to the system. Distinct from the interaction log, which records
 * what happened with a contact - the two answer different questions when something is
 * disputed months later. The actor may be "system", e.g. a send refused at the gate.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorLabel: text("actor_label").notNull(),
    kind: auditKind("kind").notNull(),
    action: text("action").notNull(),
    target: text("target").notNull(),
    entityType: text("entity_type"),
    entityId: uuid("entity_id"),
    metadata: jsonb("metadata"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_tenant_time_idx").on(t.tenantId, t.occurredAt)],
);

export const adapterStatus = pgEnum("adapter_status", ["ok", "degraded", "down"]);

/** Health of each channel adapter, so a silently dead inbox is visible. */
export const channelAdapters = pgTable(
  "channel_adapters",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    status: adapterStatus("status").notNull().default("ok"),
    lastReceivedAt: timestamp("last_received_at", { withTimezone: true }),
    receivedToday: integer("received_today").notNull().default(0),
  },
  (t) => [uniqueIndex("channel_adapters_uq").on(t.tenantId, t.name)],
);

/** Per-form consent wording. Changing a template must not rewrite history, which is
 *  why consents.wording_shown stores the text rather than pointing here. */
export const consentTemplates = pgTable(
  "consent_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    formName: text("form_name").notNull(),
    wording: text("wording").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("consent_templates_uq").on(t.tenantId, t.formName)],
);

/** Per-jurisdiction disclosure obligations. Seeded with SA; never hardcoded (§10). */
export const disclosureRules = pgTable(
  "disclosure_rules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    jurisdiction: text("jurisdiction").notNull(),
    name: text("name").notNull(),
    detail: text("detail").notNull(),
  },
  (t) => [uniqueIndex("disclosure_rules_uq").on(t.tenantId, t.jurisdiction, t.name)],
);

/**
 * Website content edited from the console: text overrides and added blocks on built-in
 * pages, whole new pages, and the theme (path "@theme"). Versioned; see 0019. The doc
 * is validated by src/lib/site-content.ts before every write.
 */
export const siteContent = pgTable(
  "site_content",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    path: text("path").notNull(),
    version: integer("version").notNull(),
    status: text("status").$type<"draft" | "published" | "archived">().notNull(),
    doc: jsonb("doc").$type<Record<string, unknown>>().notNull(),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("site_content_version_uq").on(t.tenantId, t.path, t.version)],
);

/** Search Console, one row per day, phrase and page (0032). Pulled daily; read only. */
export const seoSearchDaily = pgTable(
  "seo_search_daily",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    day: date("day").notNull(),
    query: text("query").notNull(),
    page: text("page").notNull(),
    clicks: integer("clicks").notNull().default(0),
    impressions: integer("impressions").notNull().default(0),
    position: real("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.day, t.query, t.page] })],
);

/** Files attached to a task (0033), in the private media bucket. */
export const taskAttachments = pgTable(
  "task_attachments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    s3Key: text("s3_key").notNull(),
    fileName: text("file_name").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("task_attachments_task_idx").on(t.taskId)],
);


/** Do-now card organising (2026-11-26): pin, snooze, hide. Home screen only. */
export const todayCardPrefs = pgTable(
  "today_card_prefs",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    key: text("key").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    hidden: boolean("hidden").notNull().default(false),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.key] })],
);

/** Gmail contacts check (0040): each run, and what it found for the owner to review. */
export const gmailContactRuns = pgTable("gmail_contact_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "restrict" }),
  trigger: text("trigger").$type<"auto" | "manual">().notNull(),
  status: text("status").$type<"running" | "done" | "failed">().notNull().default("running"),
  step: text("step"),
  totals: jsonb("totals").$type<{ gmail: number; crm: number; new: number; duplicate: number; extra: number }>(),
  error: text("error"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export const gmailContactItems = pgTable(
  "gmail_contact_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    resourceName: text("resource_name").notNull(),
    etag: text("etag"),
    kind: text("kind").$type<"new" | "duplicate" | "extra">().notNull(),
    status: text("status").$type<"open" | "added" | "skipped" | "done">().notNull().default("open"),
    name: text("name").notNull(),
    emails: text("emails").array().notNull().default([]),
    phones: text("phones").array().notNull().default([]),
    crmContactId: uuid("crm_contact_id").references(() => contacts.id, { onDelete: "cascade" }),
    extra: jsonb("extra").$type<{ emails?: string[]; phones?: string[] }>(),
    suggestedRole: text("suggested_role"),
    roleReason: text("role_reason"),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("gmail_contact_items_tenant_id_resource_name_kind_key").on(t.tenantId, t.resourceName, t.kind)],
);

/** Website meeting bookings (0042): a free slot from Google Calendar, with a Meet link. */
export const bookings = pgTable("bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "restrict" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  topic: text("topic").notNull(),
  note: text("note").notNull(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  googleEventId: text("google_event_id"),
  meetUrl: text("meet_url"),
  status: text("status").$type<"booked" | "cancelled">().notNull().default("booked"),
  cancelTokenHash: text("cancel_token_hash").notNull().unique(),
  cancelledBy: text("cancelled_by"),
  cancelReason: text("cancel_reason"),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  outcome: text("outcome").$type<"went_well" | "follow_up" | "not_a_fit" | "no_show">(),
  outcomeNote: text("outcome_note"),
  outcomeAt: timestamp("outcome_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Open hours and booking rules (0043), edited on the Meetings page. One row per tenant. */
export type DayHours = { on: boolean; ranges: [string, string][] };
export const bookingSettings = pgTable("booking_settings", {
  tenantId: uuid("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "restrict" }),
  /** Keys "0" (Sunday) to "6"; ranges as "HH:MM" Adelaide time. */
  hours: jsonb("hours").$type<Record<string, DayHours>>().notNull(),
  minutes: integer("minutes").notNull().default(30),
  gap: integer("gap").notNull().default(15),
  noticeHours: integer("notice_hours").notNull().default(3),
  daysAhead: integer("days_ahead").notNull().default(30),
  maxPerDay: integer("max_per_day"),
  topics: text("topics").array().notNull(),
  daysOff: jsonb("days_off").$type<{ from: string; to: string; label: string }[]>().notNull().default([]),
  extraSlots: jsonb("extra_slots").$type<{ date: string; from: string; to: string }[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Suburb guides (0044): government open data per SA suburb, rebuilt by the import script. */
export const suburbProfiles = pgTable(
  "suburb_profiles",
  {
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    postcode: text("postcode").notNull(),
    data: jsonb("data").notNull(),
    indexable: boolean("indexable").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.slug] })],
);

/** Weekly inbox scan suggestions (0050, owner-approved 2026-12-16). One row per email. */
export const inboxItems = pgTable(
  "inbox_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    messageId: text("message_id").notNull(),
    threadId: text("thread_id"),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    fromName: text("from_name").notNull().default(""),
    fromEmail: text("from_email").notNull().default(""),
    subject: text("subject").notNull().default(""),
    relevant: boolean("relevant").notNull(),
    kind: text("kind").$type<"opportunity" | "task" | "deadline" | "flagged">(),
    priority: text("priority").$type<"high" | "normal">().notNull().default("normal"),
    title: text("title").notNull().default(""),
    reason: text("reason").notNull().default(""),
    dueDate: date("due_date"),
    starred: boolean("starred").notNull().default(false),
    contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    status: text("status").$type<"open" | "done" | "ignored">().notNull().default("open"),
    snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    attachments: text("attachments").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("inbox_items_tenant_id_message_id_key").on(t.tenantId, t.messageId)],
);

/** Senders the owner never wants suggested by the inbox scan (0051). */
export const inboxBlockedSenders = pgTable(
  "inbox_blocked_senders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("inbox_blocked_senders_tenant_id_email_key").on(t.tenantId, t.email)],
);
