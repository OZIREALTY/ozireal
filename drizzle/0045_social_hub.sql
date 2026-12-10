--------------------------------------------------------------------------------
-- Social Media hub (owner, 2026-12-10): one idea becomes a version per network,
-- each approved by a human (rule 1). Google Business joins the networks. Nothing
-- here publishes: posting needs a connected network and an approval.
--------------------------------------------------------------------------------
ALTER TYPE "social_network" ADD VALUE IF NOT EXISTS 'google_business';
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "group_id" uuid;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "idea" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "headline" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "style" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "tone" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "image_idea" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "scheduled_for" timestamptz;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "approved_at" timestamptz;
CREATE INDEX IF NOT EXISTS "social_posts_group_idx" ON "social_posts" ("tenant_id", "group_id");
