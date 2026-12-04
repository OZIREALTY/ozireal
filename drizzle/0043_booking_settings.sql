--------------------------------------------------------------------------------
-- Meetings dashboard (owner, 2026-12-04): open hours and booking rules set in the
-- CRM drive the website's time picker; each booking can carry an outcome.
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "booking_settings" (
  "tenant_id" uuid PRIMARY KEY REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "hours" jsonb NOT NULL,
  "minutes" integer NOT NULL DEFAULT 30 CHECK ("minutes" BETWEEN 15 AND 120),
  "gap" integer NOT NULL DEFAULT 15 CHECK ("gap" BETWEEN 0 AND 60),
  "notice_hours" integer NOT NULL DEFAULT 3 CHECK ("notice_hours" BETWEEN 0 AND 168),
  "days_ahead" integer NOT NULL DEFAULT 30 CHECK ("days_ahead" BETWEEN 1 AND 90),
  "max_per_day" integer CHECK ("max_per_day" IS NULL OR "max_per_day" BETWEEN 1 AND 20),
  "topics" text[] NOT NULL,
  "days_off" jsonb NOT NULL DEFAULT '[]',
  "extra_slots" jsonb NOT NULL DEFAULT '[]',
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE "booking_settings" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "booking_settings";
CREATE POLICY "tenant_isolation" ON "booking_settings" USING ("tenant_id" = current_tenant_id()) WITH CHECK ("tenant_id" = current_tenant_id());
GRANT SELECT, INSERT, UPDATE ON "booking_settings" TO ozirealty_app;

ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "outcome" text CHECK ("outcome" IN ('went_well', 'follow_up', 'not_a_fit', 'no_show'));
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "outcome_note" text;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "outcome_at" timestamptz;
