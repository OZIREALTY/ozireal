import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { asc, eq, and } from "drizzle-orm";
import { withTenant } from "@/db";
import { listingMedia, listings, properties, socialPosts, suburbs } from "@/db/schema";
import { runTask } from "@/server/ai/run-task";
import { loadPrompt } from "@/server/ai/prompts";
import { getMedia, mediaUrl, putMedia } from "@/server/media/s3";
import { copyStock, searchStock } from "./stock";

/**
 * Claude designs each social picture from scratch (owner, 2026-12-13: "no template,
 * design it yourself"). It writes SVG around a real photo — the listing's own, or a free
 * Pixabay / Pexels one — and the box draws it to PNG. The result is a draft like the
 * text: nothing posts without approval (rule 1).
 */

export const SIZES: Record<string, { w: number; h: number }> = {
  instagram: { w: 1080, h: 1350 },
  facebook: { w: 1200, h: 630 },
  linkedin: { w: 1200, h: 1200 },
  google_business: { w: 1200, h: 900 },
};

const out = z.object({ svg: z.string().min(50).max(60_000), note: z.string().max(300).optional() });

/** Only drawing elements; the photo is the one allowed href, swapped in by us. */
function cleanSvg(svg: string): string {
  const s = svg.trim();
  if (!s.startsWith("<svg") || !s.endsWith("</svg>")) throw new Error("The design was not an SVG.");
  if (/<\s*(script|foreignObject|style|iframe|use)\b/i.test(s)) throw new Error("The design used a blocked element.");
  if (/\son[a-z]+\s*=/i.test(s)) throw new Error("The design used an event handler.");
  const hrefs = s.match(/\b(xlink:)?href\s*=\s*"[^"]*"/gi) ?? [];
  if (hrefs.some((h) => !/"PHOTO"$/.test(h))) throw new Error("The design linked outside itself.");
  if (/url\(\s*['"]?(?!#)/i.test(s)) throw new Error("The design linked outside itself.");
  return s;
}

async function mediaBytes(url: string): Promise<Uint8Array | null> {
  const key = url.startsWith("/media/") ? url.slice(7) : null;
  if (!key) return null;
  const m = await getMedia(key);
  const body = m.body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
  return body?.transformToByteArray ? body.transformToByteArray() : null;
}

/** Words for a stock search, from the picture idea. */
function stockWords(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/\b(adelaide|south australia|australia|ozi realty|a|an|the|of|in|on|with|and|for|to|at|showing|photo|image|picture|close-up|shot)\b/g, " ")
      .replace(/[^a-z\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 4)
      .join(" ") || "modern house"
  );
}

export async function designSocialImage(tenantId: string, postId: string, lastTry = true) {
  const [p] = await withTenant(tenantId, (tx) =>
    tx.select().from(socialPosts).where(eq(socialPosts.id, postId)).limit(1),
  );
  if (!p) return { skipped: "gone" };
  if (p.status !== "draft") return { skipped: "not a draft" };
  const size = SIZES[p.network] ?? SIZES.facebook;

  try {
    // 1. The photo: kept if already chosen, else the listing's first photo, else stock.
    let photoUrl = p.photoUrl;
    let credit = p.imageCredit;
    let property: Record<string, unknown> | null = null;
    if (p.listingId) {
      const [l] = await withTenant(tenantId, (tx) =>
        tx
          .select({
            suburb: suburbs.name,
            priceDisplay: listings.priceDisplay,
            status: listings.status,
            beds: properties.beds,
            baths: properties.baths,
            parking: properties.parking,
            type: properties.propertyType,
          })
          .from(listings)
          .innerJoin(properties, eq(properties.id, listings.propertyId))
          .leftJoin(suburbs, eq(suburbs.id, properties.suburbId))
          .where(eq(listings.id, p.listingId!))
          .limit(1),
      );
      property = l ?? null;
      if (!photoUrl) {
        const [m] = await withTenant(tenantId, (tx) =>
          tx
            .select({ key: listingMedia.s3Key })
            .from(listingMedia)
            .where(and(eq(listingMedia.listingId, p.listingId!), eq(listingMedia.kind, "photo")))
            .orderBy(asc(listingMedia.sortOrder))
            .limit(1),
        );
        if (m) {
          photoUrl = mediaUrl(m.key);
          credit = null;
        }
      }
    }
    const graphicOnly = p.style === "big_number" || p.style === "poll";
    if (!photoUrl && !graphicOnly) {
      const found = await searchStock(tenantId, stockWords(p.imageIdea ?? p.headline ?? "home"), 1);
      const pick = found.photos[Math.floor(Math.random() * Math.min(3, found.photos.length))];
      if (pick) {
        const c = await copyStock(tenantId, pick.id);
        photoUrl = c.url;
        credit = c.credit;
      }
    }

    // 2. The photo as Claude sees it (small) and as the SVG embeds it (canvas-sized).
    let photoForSvg: string | null = null;
    let photoForEye: string | null = null;
    if (photoUrl) {
      const bytes = await mediaBytes(photoUrl);
      if (bytes) {
        const big = await sharp(bytes).rotate().resize(size.w, size.h, { fit: "inside", withoutEnlargement: false }).jpeg({ quality: 85 }).toBuffer();
        const small = await sharp(bytes).rotate().resize(640, 640, { fit: "inside" }).jpeg({ quality: 70 }).toBuffer();
        photoForSvg = `data:image/jpeg;base64,${big.toString("base64")}`;
        photoForEye = small.toString("base64");
      }
    }

    // 3. Claude designs.
    const prompt = loadPrompt("social-image.v1");
    const brief = {
      network: p.network,
      width: size.w,
      height: size.h,
      headline: p.headline ?? "",
      body: p.body.slice(0, 1200),
      style: p.style,
      tone: p.tone,
      imageIdea: p.imageIdea,
      property,
      hasPhoto: !!photoForSvg,
      variant: Math.floor(Math.random() * 1000),
    };
    const { data } = await runTask(out, {
      task: "social-image-design",
      model: "sonnet",
      output: "structured",
      system: [{ text: prompt.text, cache: true }],
      messages: [
        {
          role: "user",
          content: [
            ...(photoForEye ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: photoForEye } }] : []),
            { type: "text" as const, text: JSON.stringify(brief) },
          ],
        },
      ],
      maxTokens: 12000,
      effort: "medium",
      tenantId,
      entity: { type: "social_post", id: postId },
      promptVersion: prompt.version,
    });

    // 4. Check it, put the photo in, draw it.
    let svg = cleanSvg(data.svg);
    svg = photoForSvg ? svg.replace(/(xlink:)?href\s*=\s*"PHOTO"/gi, `href="${photoForSvg}"`) : svg.replace(/<image\b[^>]*\/>/gi, "");
    const png = await sharp(Buffer.from(svg), { density: 72 }).resize(size.w, size.h, { fit: "fill" }).png({ compressionLevel: 9 }).toBuffer();
    const key = `t/${tenantId}/b/${randomUUID()}.png`;
    await putMedia(key, new Uint8Array(png), "image/png");

    await withTenant(tenantId, (tx) =>
      tx
        .update(socialPosts)
        .set({ imageUrl: mediaUrl(key), photoUrl, imageCredit: credit, imageStatus: "ready" })
        .where(eq(socialPosts.id, postId)),
    );
    return { ok: true, note: data.note };
  } catch (e) {
    // A retry follows unless this was the last try: keep "designing" so the page waits.
    if (lastTry) await withTenant(tenantId, (tx) => tx.update(socialPosts).set({ imageStatus: "failed" }).where(eq(socialPosts.id, postId)));
    throw e;
  }
}
