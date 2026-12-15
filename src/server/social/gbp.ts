import { getSecret, putSecret } from "@/server/secrets";

/**
 * Google Business Profile posting (owner, 2026-12-16; API access approved that day for
 * project 22410673278). Same OAuth client as Google Calendar/Contacts; the long-lived
 * sign-in and the chosen location are tenant secrets, encrypted at rest. Plain fetch.
 * Posting only for versions a human approved (rule 1) — publish.ts is the only caller.
 */
const SCOPE = "https://www.googleapis.com/auth/business.manage";
const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";

export type GbpProfile = { account: string; location: string; title: string; connectedAt: string };

function client() {
  const id = process.env.GOOGLE_CONTACTS_CLIENT_ID;
  const secret = process.env.GOOGLE_CONTACTS_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Google is not set up on the server.");
  return { id, secret };
}

export function gbpRedirect() {
  return `${(process.env.AUTH_URL ?? "https://crm.ozirealty.com.au").replace(/\/$/, "")}/api/social/callback/google`;
}

export function gbpAuthUrl(state: string) {
  const qs = new URLSearchParams({
    client_id: client().id,
    redirect_uri: gbpRedirect(),
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${AUTH}?${qs}`;
}

async function gget<T>(token: string, url: string): Promise<T> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  const j = (await r.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!r.ok) throw new Error(`Google: ${j.error?.message ?? r.status}`);
  return j;
}

export async function connectGbp(tenantId: string, userId: string, code: string): Promise<GbpProfile> {
  const { id, secret } = client();
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: gbpRedirect(), grant_type: "authorization_code" }),
  });
  const t = (await r.json()) as { access_token?: string; refresh_token?: string; error_description?: string };
  if (!r.ok || !t.access_token) throw new Error(t.error_description ?? "Google did not accept the sign-in.");
  if (!t.refresh_token) throw new Error("Google did not give a lasting sign-in. Press Connect again.");

  const { accounts = [] } = await gget<{ accounts?: { name: string; accountName?: string }[] }>(
    t.access_token,
    "https://mybusinessaccountmanagement.googleapis.com/v1/accounts",
  );
  let found: GbpProfile | null = null;
  for (const a of accounts) {
    const { locations = [] } = await gget<{ locations?: { name: string; title?: string }[] }>(
      t.access_token,
      `https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?readMask=name,title&pageSize=10`,
    );
    if (locations[0]) {
      found = { account: a.name, location: locations[0].name, title: locations[0].title ?? "Business profile", connectedAt: new Date().toISOString() };
      break;
    }
  }
  if (!found) throw new Error("This Google account doesn't manage a business profile. Sign in with the one that does.");
  await putSecret(tenantId, "GBP_REFRESH_TOKEN", t.refresh_token, userId);
  await putSecret(tenantId, "GBP_PROFILE", JSON.stringify(found), userId);
  return found;
}

export async function gbpProfile(tenantId: string): Promise<GbpProfile | null> {
  const raw = await getSecret(tenantId, "GBP_PROFILE").catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GbpProfile;
  } catch {
    return null;
  }
}

async function accessToken(tenantId: string) {
  const refresh = await getSecret(tenantId, "GBP_REFRESH_TOKEN");
  if (!refresh) throw new Error("Google Business is not connected. Settings → Social networks → Connect.");
  const { id, secret } = client();
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refresh, client_id: id, client_secret: secret, grant_type: "refresh_token" }),
  });
  const j = (await r.json()) as { access_token?: string; error?: string };
  if (!r.ok || !j.access_token) throw new Error(j.error === "invalid_grant" ? "Google disconnected the business profile. Press Connect again." : "Google did not answer.");
  return j.access_token;
}

/** One local post: text, the designed picture, and a Learn more button. */
export async function postToGbp(tenantId: string, p: { body: string; imageUrl: string | null; link: string }) {
  const prof = await gbpProfile(tenantId);
  if (!prof) throw new Error("Google Business is not connected. Settings → Social networks → Connect.");
  const token = await accessToken(tenantId);
  const loc = prof.location.split("/").pop();
  const r = await fetch(`https://mybusiness.googleapis.com/v4/${prof.account}/locations/${loc}/localPosts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      languageCode: "en-AU",
      topicType: "STANDARD",
      // Google caps a post at 1,500 characters and rejects phone numbers in it.
      summary: p.body.slice(0, 1500),
      ...(p.imageUrl ? { media: [{ mediaFormat: "PHOTO", sourceUrl: p.imageUrl }] } : {}),
      callToAction: { actionType: "LEARN_MORE", url: p.link },
    }),
  });
  const j = (await r.json().catch(() => ({}))) as { name?: string; searchUrl?: string; state?: string; error?: { message?: string } };
  if (!r.ok || !j.name) throw new Error(`Google Business: ${j.error?.message ?? r.status}`);
  return { url: j.searchUrl ?? null, externalId: j.name };
}
