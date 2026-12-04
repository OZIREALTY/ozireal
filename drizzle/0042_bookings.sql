--------------------------------------------------------------------------------
-- Website meeting bookings (owner, 2026-12-04): a visitor picks a free time from
-- the agent's Google Calendar; the event carries a Google Meet link; either side
-- cancels from the email through a private link (only its sha256 is stored).
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "bookings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "contact_id" uuid REFERENCES "contacts"("id") ON DELETE SET NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "topic" text NOT NULL,
  "note" text NOT NULL,
  "first_name" text NOT NULL,
  "last_name" text NOT NULL,
  "email" text NOT NULL,
  "phone" text NOT NULL,
  "google_event_id" text,
  "meet_url" text,
  "status" text NOT NULL DEFAULT 'booked' CHECK ("status" IN ('booked', 'cancelled')),
  "cancel_token_hash" text NOT NULL UNIQUE,
  "cancelled_by" text,
  "cancel_reason" text,
  "cancelled_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "bookings_tenant_start_idx" ON "bookings" ("tenant_id", "starts_at");

ALTER TABLE "bookings" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "bookings";
CREATE POLICY "tenant_isolation" ON "bookings" USING ("tenant_id" = current_tenant_id()) WITH CHECK ("tenant_id" = current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON "bookings" TO ozirealty_app;
