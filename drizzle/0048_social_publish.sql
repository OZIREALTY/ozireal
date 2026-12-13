--------------------------------------------------------------------------------
-- Publishing (owner, 2026-12-13): approved versions post at their time. A version
-- is claimed as 'posting' while it goes out, so it can never post twice.
--------------------------------------------------------------------------------
ALTER TYPE "publish_status" ADD VALUE IF NOT EXISTS 'posting';
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "published_url" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "publish_error" text;
