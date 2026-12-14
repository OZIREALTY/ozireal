import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db, withTenant } from "@/db";
import { socialPosts, tenants } from "@/db/schema";
import { getSecret } from "@/server/secrets";
import { getMedia, mediaUrl, putMedia } from "@/server/media/s3";
import { GRAPH, metaPage } from "./meta";
import { linkedinProfile } from "./linkedin";

/**
 * Publishing (owner, 2026-12-13). Runs every 5 minutes and posts ONLY versions a human
 * approved (approved_at set, rule 1 §3) whose time has come. No approval, no post — there
 * is no other way into this function. Each version is claimed before posting so a
 * restart mid-run cannot post it twice.
 */

const SITE = "https://www.ozirealty.com.au";

/** "Best time" when Esi didn't pick one: the next of these Adelaide hours after approval. */
const BEST_HOUR: Record<string, number> = { instagram: 18, facebook: 19, linkedin: 8, google_business: 10 };

function adelaideHour(d: Date) {
  return Number(new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Adelaide", hour: "numeric", hourCycle: "h23" }).format(d));
}

/** When an approved version is due. */
export function dueAt(network: string, approvedAt: Date, scheduledFor: Date | null): Date {
  if (scheduledFor) return scheduledFor;
  const want = BEST_HOUR[network] ?? 10;
  // Walk forward hour by hour (max 2 days) to the first wanted Adelaide hour.
  const t = new Date(approvedAt);
  t.setUTCMinutes(0, 0, 0);
  for (let i = 0; i < 49; i++) {
    t.setUTCHours(t.getUTCHours() + 1);
    if (adelaideHour(t) === want) return t;
  }
  return t;
}

async function bytesOf(url: string): Promise<Uint8Array> {
  const m = await getMedia(url.replace(/^\/media\//, ""));
  const body = m.body as { transformToByteArray: () => Promise<Uint8Array> };
  return body.transformToByteArray();
}

/** Instagram only takes JPEG: keep a JPEG copy beside the PNG, returned as a public URL. */
async function jpegUrl(tenantId: string, pngUrl: string) {
  // Instagram's spec (2026-12-14, after a blank post): plain baseline sRGB JPEG, 4:2:0,
  // no metadata, 1080 wide, aspect between 4:5 and 1.91:1.
  const jpg = await sharp(await bytesOf(pngUrl))
    .flatten({ background: "#ffffff" })
    .resize({ width: 1080, height: 1350, fit: "cover" })
    .toColorspace("srgb")
    .jpeg({ quality: 90, progressive: false, chromaSubsampling: "4:2:0", mozjpeg: false })
    .toBuffer();
  const key = `t/${tenantId}/b/${randomUUID()}.jpg`;
  await putMedia(key, new Uint8Array(jpg), "image/jpeg");
  const url = SITE + mediaUrl(key);
  // Make sure the public link really serves the JPEG before Instagram fetches it.
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url, { cache: "no-store" }).catch(() => null);
    if (r?.ok && r.headers.get("content-type")?.startsWith("image/jpeg")) {
      const n = (await r.arrayBuffer()).byteLength;
      if (n === jpg.byteLength) return url;
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("The picture link did not load publicly, so it was not sent to Instagram. Try again.");
}

type Post = typeof socialPosts.$inferSelect;
type Result = { url: string | null };

async function toFacebook(tenantId: string, p: Post): Promise<Result> {
  const page = await metaPage(tenantId);
  const token = await getSecret(tenantId, "META_PAGE_TOKEN");
  if (!page || !token) throw new Error("Facebook is not connected. Settings → Social networks → Connect.");
  const form = new URLSearchParams({ access_token: token });
  let path: string;
  if (p.imageUrl) {
    path = `${page.pageId}/photos`;
    form.set("url", SITE + p.imageUrl);
    form.set("caption", p.body);
  } else {
    path = `${page.pageId}/feed`;
    form.set("message", p.body);
  }
  const r = await fetch(`${GRAPH}/${path}`, { method: "POST", body: form });
  const j = (await r.json()) as { id?: string; post_id?: string; error?: { message: string } };
  if (!r.ok || j.error) throw new Error(`Facebook: ${j.error?.message ?? r.status}`);
  const id = j.post_id ?? j.id;
  return { url: id ? `https://www.facebook.com/${id}` : null };
}

async function toInstagram(tenantId: string, p: Post): Promise<Result> {
  const page = await metaPage(tenantId);
  const token = await getSecret(tenantId, "META_PAGE_TOKEN");
  if (!page?.igId || !token) throw new Error("Instagram is not connected. Settings → Social networks → Connect.");
  if (!p.imageUrl) throw new Error("Instagram needs a picture. Wait for the design, or press New design.");
  const image = await jpegUrl(tenantId, p.imageUrl);
  const c = await fetch(`${GRAPH}/${page.igId}/media`, {
    method: "POST",
    body: new URLSearchParams({ image_url: image, caption: p.body.slice(0, 2200), access_token: token }),
  });
  const cj = (await c.json()) as { id?: string; error?: { message: string } };
  if (!c.ok || !cj.id) throw new Error(`Instagram: ${cj.error?.message ?? c.status}`);
  // The container must finish processing before it can be published.
  // Publish only once Instagram says the picture is fully processed (up to ~90 s).
  let ready = false;
  for (let i = 0; i < 30 && !ready; i++) {
    const s = await fetch(`${GRAPH}/${cj.id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`);
    const sj = (await s.json()) as { status_code?: string; status?: string };
    if (sj.status_code === "FINISHED") ready = true;
    else if (sj.status_code === "ERROR" || sj.status_code === "EXPIRED") throw new Error(`Instagram could not read the picture (${sj.status ?? sj.status_code}).`);
    else await new Promise((res) => setTimeout(res, 3000));
  }
  if (!ready) throw new Error("Instagram was still processing the picture after 90 seconds. Try again.");
  const pub = await fetch(`${GRAPH}/${page.igId}/media_publish`, {
    method: "POST",
    body: new URLSearchParams({ creation_id: cj.id, access_token: token }),
  });
  const pj = (await pub.json()) as { id?: string; error?: { message: string } };
  if (!pub.ok || !pj.id) throw new Error(`Instagram: ${pj.error?.message ?? pub.status}`);
  const link = await fetch(`${GRAPH}/${pj.id}?fields=permalink&access_token=${encodeURIComponent(token)}`)
    .then((r) => r.json() as Promise<{ permalink?: string }>)
    .catch(() => ({ permalink: undefined }));
  return { url: link.permalink ?? `https://www.instagram.com/${page.igUsername ?? ""}` };
}

const LI = "https://api.linkedin.com/rest";
/**
 * LinkedIn retires API versions about a year after release, so no fixed version lasts.
 * Try last month first and step back until LinkedIn accepts one; remember it.
 */
let liVersion: string | null = null;
function liCandidates() {
  const out: string[] = [];
  const d = new Date();
  for (let i = 1; i <= 10; i++) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    out.push(`${x.getUTCFullYear()}${String(x.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return liVersion ? [liVersion, ...out.filter((v) => v !== liVersion)] : out;
}
async function liFetch(url: string, init: RequestInit & { headers: Record<string, string> }) {
  let last: Response | null = null;
  for (const v of liCandidates()) {
    const r = await fetch(url, { ...init, headers: { ...init.headers, "LinkedIn-Version": v } });
    if (r.status === 426 || (r.status === 400 && (await r.clone().text()).includes("not active"))) {
      last = r;
      continue;
    }
    liVersion = v;
    return r;
  }
  return last!;
}

const LI_HEADERS = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "X-Restli-Protocol-Version": "2.0.0",
});

async function toLinkedIn(tenantId: string, p: Post): Promise<Result> {
  const prof = await linkedinProfile(tenantId);
  const token = await getSecret(tenantId, "LINKEDIN_TOKEN");
  if (!prof || !token) throw new Error("LinkedIn is not connected. Settings → Social networks → Connect.");
  if (new Date(prof.expiresAt) < new Date()) throw new Error("LinkedIn sign-in expired. Settings → Social networks → Reconnect.");
  const author = `urn:li:person:${prof.sub}`;
  let media: { id: string; altText?: string } | undefined;
  if (p.imageUrl) {
    const init = await liFetch(`${LI}/images?action=initializeUpload`, {
      method: "POST",
      headers: { ...LI_HEADERS(token), "content-type": "application/json" },
      body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
    });
    const ij = (await init.json()) as { value?: { uploadUrl: string; image: string }; message?: string };
    if (!init.ok || !ij.value) throw new Error(`LinkedIn image: ${ij.message ?? init.status}`);
    const up = await fetch(ij.value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: Buffer.from(await bytesOf(p.imageUrl)) });
    if (!up.ok) throw new Error(`LinkedIn image upload: ${up.status}`);
    media = { id: ij.value.image, altText: (p.headline ?? "").slice(0, 120) };
  }
  const r = await liFetch(`${LI}/posts`, {
    method: "POST",
    headers: { ...LI_HEADERS(token), "content-type": "application/json" },
    body: JSON.stringify({
      author,
      // LinkedIn's "little text" format treats these characters as markup.
      commentary: p.body.replace(/([\\|{}@\[\]()<>*_~])/g, "\\$1"),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(media ? { content: { media } } : {}),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });
  if (!r.ok) {
    const t = await r.text();
    throw new Error(`LinkedIn: ${t.slice(0, 300) || r.status}`);
  }
  const id = r.headers.get("x-restli-id");
  return { url: id ? `https://www.linkedin.com/feed/update/${id}` : null };
}

async function publishOne(tenantId: string, p: Post): Promise<Result> {
  if (p.network === "facebook") return toFacebook(tenantId, p);
  if (p.network === "instagram") return toInstagram(tenantId, p);
  if (p.network === "linkedin") return toLinkedIn(tenantId, p);
  throw new Error("Google Business is not connected yet (waiting for Google's approval).");
}

export async function publishDue() {
  const ts = await db.select({ id: tenants.id }).from(tenants);
  let posted = 0;
  let failed = 0;
  for (const t of ts) {
    const ready = await withTenant(t.id, (tx) =>
      tx
        .select()
        .from(socialPosts)
        .where(and(eq(socialPosts.status, "draft"), isNotNull(socialPosts.approvedAt), isNull(socialPosts.publishError))),
    );
    for (const p of ready) {
      if (!p.approvedAt || dueAt(p.network, p.approvedAt, p.scheduledFor) > new Date()) continue;
      if (p.imageStatus === "designing") continue; // wait for the picture
      // Claim it: only one run may post a version.
      const [claimed] = await withTenant(t.id, (tx) =>
        tx
          .update(socialPosts)
          .set({ status: "posting" })
          .where(and(eq(socialPosts.id, p.id), eq(socialPosts.status, "draft"), isNotNull(socialPosts.approvedAt)))
          .returning({ id: socialPosts.id }),
      );
      if (!claimed) continue;
      try {
        const r = await publishOne(t.id, p);
        await withTenant(t.id, (tx) =>
          tx.update(socialPosts).set({ status: "published", publishedAt: new Date(), publishedUrl: r.url }).where(eq(socialPosts.id, p.id)),
        );
        posted++;
      } catch (e) {
        // Back to an approved draft with the reason shown; Esi presses Try again.
        await withTenant(t.id, (tx) =>
          tx.update(socialPosts).set({ status: "draft", publishError: (e as Error).message.slice(0, 500) }).where(eq(socialPosts.id, p.id)),
        );
        failed++;
        console.error(`[social] ${p.network} ${p.id} not posted:`, (e as Error).message);
      }
    }
  }
  return { posted, failed };
}
