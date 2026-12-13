import { randomUUID } from "node:crypto";
import { getSecret } from "@/server/secrets";
import { mediaUrl, putMedia, sniffImage } from "@/server/media/s3";

/**
 * Free stock photos for social images (owner, 2026-12-13): Pixabay (key in the server
 * env, already used by the blog) and Pexels (optional, key in Settings → Keys). Ids are
 * prefixed by source, "pb:123" / "px:456". A chosen photo is copied into our own bucket
 * because both libraries' links expire.
 */
export type StockPhoto = { id: string; thumb: string; user: string; tags: string };

const MAX = 8 * 1024 * 1024;

async function pixabay(params: Record<string, string>) {
  const key = process.env.PIXABAY_API_KEY;
  if (!key) return null;
  const qs = new URLSearchParams({ key, image_type: "photo", safesearch: "true", ...params });
  const r = await fetch(`https://pixabay.com/api/?${qs}`, { cache: "no-store" });
  if (!r.ok) return null;
  return (await r.json()) as { hits: { id: number; webformatURL: string; largeImageURL: string; user: string; tags: string }[] };
}

type PxPhoto = { id: number; photographer: string; alt: string; src: { medium: string; large2x: string } };
async function pexels(tenantId: string, path: string) {
  const key = await getSecret(tenantId, "PEXELS_API_KEY");
  if (!key) return null;
  const r = await fetch(`https://api.pexels.com/v1/${path}`, { headers: { Authorization: key }, cache: "no-store" });
  if (!r.ok) return null;
  return r.json();
}

/** Both libraries, interleaved so neither crowds the other out. */
export async function searchStock(tenantId: string, q: string, page: number): Promise<{ photos: StockPhoto[]; more: boolean }> {
  const [pb, px] = await Promise.all([
    pixabay({ q, page: String(page), per_page: "6" }).catch(() => null),
    pexels(tenantId, `search?${new URLSearchParams({ query: q, page: String(page), per_page: "6" })}`).catch(() => null) as Promise<{ photos: PxPhoto[] } | null>,
  ]);
  const a: StockPhoto[] = (pb?.hits ?? []).map((h) => ({ id: `pb:${h.id}`, thumb: h.webformatURL, user: `${h.user} / Pixabay`, tags: h.tags }));
  const b: StockPhoto[] = (px?.photos ?? []).map((p) => ({ id: `px:${p.id}`, thumb: p.src.medium, user: `${p.photographer} / Pexels`, tags: p.alt ?? "" }));
  const photos: StockPhoto[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) photos.push(a[i]);
    if (b[i]) photos.push(b[i]);
  }
  return { photos, more: photos.length >= 6 && page < 10 };
}

/** Copy one stock photo into our bucket. Returns its /media url and credit. */
export async function copyStock(tenantId: string, id: string): Promise<{ url: string; credit: string }> {
  const [src, raw] = id.split(":");
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error("No photo chosen.");
  let big: string;
  let credit: string;
  if (src === "pb") {
    const h = (await pixabay({ id: String(n) }))?.hits[0];
    if (!h) throw new Error("That photo is no longer on Pixabay.");
    big = h.largeImageURL;
    credit = `${h.user.slice(0, 80)} / Pixabay`;
  } else if (src === "px") {
    const p = (await pexels(tenantId, `photos/${n}`)) as PxPhoto | null;
    if (!p) throw new Error("That photo is no longer on Pexels.");
    big = p.src.large2x;
    credit = `${p.photographer.slice(0, 80)} / Pexels`;
  } else throw new Error("Unknown photo library.");
  const r = await fetch(big, { cache: "no-store" });
  if (!r.ok) throw new Error("The photo did not download. Try another.");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength > MAX) throw new Error("That photo is too large. Try another.");
  const kind = sniffImage(bytes);
  if (!kind) throw new Error("That photo is not a JPEG, PNG or WebP.");
  const key = `t/${tenantId}/b/${randomUUID()}.${kind.ext}`;
  await putMedia(key, bytes, kind.type);
  return { url: mediaUrl(key), credit };
}
