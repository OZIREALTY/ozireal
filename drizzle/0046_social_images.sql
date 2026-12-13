--------------------------------------------------------------------------------
-- Social post images (owner, 2026-12-13): Claude designs a picture for each
-- version, around a listing photo or a free stock photo. Still drafts; rule 1.
--------------------------------------------------------------------------------
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "image_url" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "photo_url" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "image_credit" text;
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "image_status" text;
