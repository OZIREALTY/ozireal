--------------------------------------------------------------------------------
-- Content plan (owner, 2026-12-13): a post made from one of the agency's own
-- articles, pages or listings remembers which, so the plan can show "shared".
--------------------------------------------------------------------------------
ALTER TABLE "social_posts" ADD COLUMN IF NOT EXISTS "source_url" text;
