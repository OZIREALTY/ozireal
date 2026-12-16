--------------------------------------------------------------------------------
-- "From inbox" tab controls (owner-approved preview, 2026-12-16): snooze, attachment
-- names for the card, when a decision was made, and senders the owner never wants
-- suggested again (undo from the tab's Blocked senders view).
--------------------------------------------------------------------------------
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "snoozed_until" timestamptz;
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "decided_at" timestamptz;
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "attachments" text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS "inbox_blocked_senders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "email" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("tenant_id", "email")
);
ALTER TABLE "inbox_blocked_senders" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "inbox_blocked_senders";
CREATE POLICY "tenant_isolation" ON "inbox_blocked_senders" USING ("tenant_id" = current_tenant_id()) WITH CHECK ("tenant_id" = current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON "inbox_blocked_senders" TO ozirealty_app;
