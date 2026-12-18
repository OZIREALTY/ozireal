/**
 * The one way a web address (slug) is made from a title (owner, 2026-12-18).
 *
 * A blog address is fixed once published, so a bad cut is permanent. Two copies of this
 * used to slice at 80/90 characters and left "...before-signi" live. This one only ever
 * cuts between whole words, and keeps addresses short (search engines show ~60-70 chars).
 */
export const SLUG_MAX = 70;

export function slugify(s: string, fallback = "post"): string {
  const full = s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (full.length <= SLUG_MAX) return full || fallback;
  const cut = full.slice(0, SLUG_MAX + 1);
  const end = cut.lastIndexOf("-");
  // One enormous word: keep it whole rather than break it.
  const words = end > 0 ? cut.slice(0, end) : full.split("-")[0];
  return words.replace(/-+$/, "") || fallback;
}
