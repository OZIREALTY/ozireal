import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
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

const review = z.object({ fine: z.boolean(), problems: z.string().max(1000).optional(), svg: z.string().max(60_000).optional() });

/**
 * Esi's photo with "Esi Dor" under it, on every picture (owner, 2026-12-13). Drawn by
 * the app, not the model, so it is always the same and always right. The designer is
 * told to keep this corner clear.
 */
/** The logo plate, bottom-left (owner, 2026-12-13): white so the navy logo reads anywhere. */
export function logoBox(w: number, h: number) {
  const lw = Math.round(Math.min(w, h * 1.2) * 0.24);
  const lh = Math.round((lw * 140) / 908);
  const pad = Math.round(lh * 0.45);
  const m = Math.round(Math.min(w, h) * 0.035);
  const pw = lw + pad * 2;
  const ph = lh + pad * 2;
  return { lw, lh, pad, m, pw, ph, x: m, y: h - m - ph };
}

export function badgeBox(w: number, h: number) {
  const d = Math.round(Math.min(w, h) * 0.17);
  const m = Math.round(Math.min(w, h) * 0.035);
  const nameH = Math.round(d * 0.3);
  const boxW = Math.round(d * 1.3);
  const gap = Math.round(d * 0.06);
  // Room above the photo for its white ring, so the ring is never cut off.
  const top = Math.max(3, Math.round(d * 0.035)) + 2;
  const boxH = top + d + gap + nameH;
  return { d, m, nameH, gap, top, boxW, x: w - m - boxW, y: h - m - boxH, boxH };
}

let face: Buffer | null | undefined;
let logo: Buffer | null | undefined;
export async function withBadge(png: Buffer, w: number, h: number): Promise<Buffer> {
  if (face === undefined) {
    face = await readFile(path.join(process.cwd(), "public/brand/esi-dor-circle.png")).catch(() => null);
  }
  logo ??= await readFile(path.join(process.cwd(), "public/brand/logo.png")).catch(() => null);
  const layers: sharp.OverlayOptions[] = [];
  if (logo) {
    const L = logoBox(w, h);
    const plate = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${L.pw}" height="${L.ph}"><rect width="${L.pw}" height="${L.ph}" rx="${Math.round(L.ph * 0.22)}" fill="#FFFFFF"/></svg>`);
    layers.push({ input: plate, left: L.x, top: L.y }, { input: await sharp(logo).resize(L.lw, L.lh).png().toBuffer(), left: L.x + L.pad, top: L.y + L.pad });
  }
  if (!face) return layers.length ? sharp(png).composite(layers).png().toBuffer() : png;
  const b = badgeBox(w, h);
  const circle = await sharp(face).resize(b.d, b.d).png().toBuffer();
  const ring = Math.max(3, Math.round(b.d * 0.035));
  const fs = Math.round(b.nameH * 0.62);
  const pillW = Math.round(fs * 4.6);
  const label = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${b.boxW}" height="${b.boxH}">` +
      `<circle cx="${b.boxW / 2}" cy="${b.top + b.d / 2}" r="${b.d / 2 + ring / 2}" fill="#FFFFFF"/>` +
      `<rect x="${(b.boxW - pillW) / 2}" y="${b.top + b.d + b.gap}" width="${pillW}" height="${b.nameH}" rx="${b.nameH / 2}" fill="#FFFFFF"/>` +
      `<text x="${b.boxW / 2}" y="${b.top + b.d + b.gap + b.nameH * 0.72}" text-anchor="middle" font-family="Inter, DejaVu Sans, sans-serif" font-weight="800" font-size="${fs}" fill="#0A182E">Esi Dor</text>` +
      `</svg>`,
  );
  return sharp(png)
    .composite([
      ...layers,
      { input: label, left: b.x, top: b.y },
      { input: circle, left: b.x + Math.round((b.boxW - b.d) / 2), top: b.y + b.top },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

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

export async function mediaBytes(url: string): Promise<Uint8Array | null> {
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
      keepClear: (() => {
        const b = badgeBox(size.w, size.h);
        const L = logoBox(size.w, size.h);
        return {
          badge: { x: b.x - b.m, y: b.y - b.m, width: size.w - b.x + b.m, height: size.h - b.y + b.m },
          logo: { x: 0, y: L.y - L.m, width: L.x + L.pw + L.m, height: size.h - L.y + L.m },
        };
      })(),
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

    // 4. Check it, put the photo in, draw it, add Esi's badge.
    const draw = async (raw: string) => {
      let svg = cleanSvg(raw);
      svg = photoForSvg ? svg.replace(/(xlink:)?href\s*=\s*"PHOTO"/gi, `href="${photoForSvg}"`) : svg.replace(/<image\b[^>]*\/>/gi, "");
      const base = await sharp(Buffer.from(svg), { density: 72 }).resize(size.w, size.h, { fit: "fill" }).png().toBuffer();
      return withBadge(base, size.w, size.h);
    };
    let png = await draw(data.svg);

    // 5. Self-check (owner, 2026-12-13): Claude looks at the finished picture once and
    // fixes what a designer would. A failed check keeps the first version.
    try {
      const look = await sharp(png).resize(800, 800, { fit: "inside" }).jpeg({ quality: 80 }).toBuffer();
      const { data: rev } = await runTask(review, {
        task: "social-image-review",
        model: "sonnet",
        output: "structured",
        system: [{ text: prompt.text, cache: true }],
        messages: [
          {
            role: "user",
            content: [
              { type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: look.toString("base64") } },
              {
                type: "text" as const,
                text:
                  `This is your design as drawn (${size.w}×${size.h}), with Esi's photo badge added by the app in the bottom-right zone. ` +
                  `Review it like a senior designer: text cut off or overflowing, overlaps, weak contrast, cramped margins, clutter, anything covering the badge zone, anything that looks amateur. ` +
                  `If it is genuinely good, return {"fine": true}. Otherwise return {"fine": false, "problems": "...", "svg": "<the corrected full SVG, same rules, href=\\"PHOTO\\" for the photo>"}.\n\nYour SVG:\n${data.svg}`,
              },
            ],
          },
        ],
        maxTokens: 12000,
        effort: "medium",
        tenantId,
        entity: { type: "social_post", id: postId },
        promptVersion: prompt.version,
      });
      if (!rev.fine && rev.svg) png = await draw(rev.svg);
    } catch (e) {
      console.error("[social] self-check skipped:", (e as Error).message);
    }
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
