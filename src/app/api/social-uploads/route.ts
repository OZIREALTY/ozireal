import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { auth } from "@/auth";
import { mediaUrl, putMedia, sniffImage } from "@/server/media/s3";

/**
 * Esi's own photos for a social idea (owner, 2026-12-15). One file per request,
 * signed-in staff only. Re-encoded to a plain JPEG (EXIF, incl. GPS, is dropped),
 * stored under an unguessable key. Nothing is published until a post is approved.
 */
const MAX = 15 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  if (!tenantId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No photo sent." }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: "That photo is over 15 MB." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!sniffImage(bytes)) return NextResponse.json({ error: "Use a JPG, PNG or WebP photo." }, { status: 400 });
  try {
    const jpg = await sharp(bytes).rotate().resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer();
    const key = `t/${tenantId}/b/${randomUUID()}.jpg`;
    await putMedia(key, new Uint8Array(jpg), "image/jpeg");
    return NextResponse.json({ ok: true, url: mediaUrl(key) });
  } catch {
    return NextResponse.json({ error: "That photo could not be read. Try another." }, { status: 400 });
  }
}
