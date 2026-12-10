import { getSecret, putSecret } from "@/server/secrets";

/**
 * Facebook Page + Instagram Business through one Meta app (owner, 2026-12-10).
 * Connect asks for the permissions the Social Media page needs; the long-lived user
 * token is swapped for the Page's token, which does not expire while the owner stays
 * an admin of the Page. Posting happens only for posts a human approved (rule 1).
 */
export const GRAPH = "https://graph.facebook.com/v23.0";
const SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
  "read_insights",
  "business_management",
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
];
export const META_REDIRECT = `${process.env.AUTH_URL ?? "https://crm.ozirealty.com.au"}/api/social/callback/meta`;

export type MetaPage = { pageId: string; pageName: string; igId: string | null; igUsername: string | null; connectedAt: string };

export async function metaApp(tenantId: string) {
  const [id, secret] = await Promise.all([getSecret(tenantId, "META_APP_ID"), getSecret(tenantId, "META_APP_SECRET")]);
  return id && secret ? { id: id.trim(), secret: secret.trim() } : null;
}

export function metaAuthUrl(appId: string, state: string) {
  const u = new URL("https://www.facebook.com/v23.0/dialog/oauth");
  u.searchParams.set("client_id", appId);
  u.searchParams.set("redirect_uri", META_REDIRECT);
  u.searchParams.set("state", state);
  u.searchParams.set("scope", SCOPES.join(","));
  u.searchParams.set("response_type", "code");
  return u.toString();
}

async function graph<T>(path: string, params: Record<string, string>): Promise<T> {
  const u = new URL(path.startsWith("http") ? path : `${GRAPH}${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { cache: "no-store" });
  const j = (await r.json()) as T & { error?: { message?: string } };
  if (!r.ok || j.error) throw new Error(j.error?.message ?? `Meta ${r.status}`);
  return j;
}

/** Code → long-lived user token → the Page (and its Instagram account) → stored encrypted. */
export async function connectMeta(tenantId: string, userId: string, code: string): Promise<MetaPage> {
  const app = await metaApp(tenantId);
  if (!app) throw new Error("Enter the Meta App ID and Secret in Settings first.");
  const short = await graph<{ access_token: string }>("/oauth/access_token", {
    client_id: app.id,
    client_secret: app.secret,
    redirect_uri: META_REDIRECT,
    code,
  });
  const long = await graph<{ access_token: string }>("/oauth/access_token", {
    grant_type: "fb_exchange_token",
    client_id: app.id,
    client_secret: app.secret,
    fb_exchange_token: short.access_token,
  });
  const pages = await graph<{ data: { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } }[] }>("/me/accounts", {
    access_token: long.access_token,
    fields: "id,name,access_token,instagram_business_account{id,username}",
  });
  // One office: prefer a Page named like the agency, else the first one granted.
  const page = pages.data.find((p) => /ozi/i.test(p.name)) ?? pages.data[0];
  if (!page) throw new Error("No Facebook Page was shared. Connect again and tick the OziRealty Page.");
  const info: MetaPage = {
    pageId: page.id,
    pageName: page.name,
    igId: page.instagram_business_account?.id ?? null,
    igUsername: page.instagram_business_account?.username ?? null,
    connectedAt: new Date().toISOString(),
  };
  await putSecret(tenantId, "META_PAGE_TOKEN", page.access_token, userId);
  await putSecret(tenantId, "META_PAGE", JSON.stringify(info), userId);
  return info;
}

export async function metaPage(tenantId: string): Promise<MetaPage | null> {
  const raw = await getSecret(tenantId, "META_PAGE").catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MetaPage;
  } catch {
    return null;
  }
}
