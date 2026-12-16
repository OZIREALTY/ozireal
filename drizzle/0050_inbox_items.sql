--------------------------------------------------------------------------------
-- Weekly inbox scan (owner-approved, 2026-12-16): once a week the agency Gmail's new
-- mail is read and anything that looks like a business opportunity, a task or a
-- deadline becomes a suggestion here. Nothing reaches a contact or a task without
-- the owner's click (rule 5). One row per email (RFC Message-ID), never re-suggested.
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "inbox_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "message_id" text NOT NULL,
  "thread_id" text,
  "received_at" timestamptz,
  "from_name" text NOT NULL DEFAULT '',
  "from_email" text NOT NULL DEFAULT '',
  "subject" text NOT NULL DEFAULT '',
  "relevant" boolean NOT NULL,
  "kind" text CHECK ("kind" IN ('opportunity', 'task', 'deadline', 'flagged')),
  "priority" text NOT NULL DEFAULT 'normal' CHECK ("priority" IN ('high', 'normal')),
  "title" text NOT NULL DEFAULT '',
  "reason" text NOT NULL DEFAULT '',
  "due_date" date,
  "starred" boolean NOT NULL DEFAULT false,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE SET NULL,
  "task_id" uuid REFERENCES "tasks"("id") ON DELETE SET NULL,
  "status" text NOT NULL DEFAULT 'open' CHECK ("status" IN ('open', 'done', 'ignored')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "message_id")
);
CREATE INDEX IF NOT EXISTS "inbox_items_open_idx" ON "inbox_items" ("tenant_id", "relevant", "status");

ALTER TABLE "inbox_items" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "inbox_items";
CREATE POLICY "tenant_isolation" ON "inbox_items" USING ("tenant_id" = current_tenant_id()) WITH CHECK ("tenant_id" = current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON "inbox_items" TO ozirealty_app;
