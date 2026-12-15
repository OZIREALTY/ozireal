--------------------------------------------------------------------------------
-- Post tracking and learned best times (owner, 2026-12-15): the network's own id
-- for each published post, and its reach, refreshed nightly.
--------------------------------------------------------------------------------
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "external_id" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "reach" integer;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "metrics_at" timestamptz;
