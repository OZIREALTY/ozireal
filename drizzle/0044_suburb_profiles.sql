--------------------------------------------------------------------------------
-- Suburb guides (owner, 2026-12-05): one profile per SA suburb, built only from
-- government open data (SA boundaries, Valuer-General prices, ABS Census, Dept for
-- Education schools, Adelaide Metro). Public by nature; rebuilt by the import script.
--------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "suburb_profiles" (
  "tenant_id" uuid NOT NULL REFERENCES "tenants"("id") ON DELETE RESTRICT,
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "postcode" text NOT NULL,
  "data" jsonb NOT NULL,
  "indexable" boolean NOT NULL DEFAULT false,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenant_id", "slug")
);
ALTER TABLE "suburb_profiles" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_isolation" ON "suburb_profiles";
CREATE POLICY "tenant_isolation" ON "suburb_profiles" USING ("tenant_id" = current_tenant_id()) WITH CHECK ("tenant_id" = current_tenant_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON "suburb_profiles" TO ozirealty_app;
