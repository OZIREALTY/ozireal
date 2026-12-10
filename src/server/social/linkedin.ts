import { getSecret, putSecret } from "@/server/secrets";

/**
 * LinkedIn personal profile posting (owner, 2026-12-10): "Share on LinkedIn" +
 * "Sign In with LinkedIn using OpenID Connect". The token lasts about 60 days, then
 * Settings shows Reconnect. Company page posting needs LinkedIn's Community Management
 * API, a separate app, later. Posting only for posts a human approved (rule 1).
 */
export const LINKEDIN_REDIRECT = `${process.env.AUTH_URL ?? "https://crm.ozirealty.com.au"}/api/social/callback/linkedin`;
const SCOPES = ["openid", "profile", "w_member_social"];

export type LinkedInProfile = { sub: string; name: string; expiresAt: string; connectedAt: string };

export async function linkedinApp(tenantId: string) {
  const [id, secret] = await Promise.all([getSecret(tenantId, "LINKEDIN_CLIENT_ID"), getSecret(tenantId, "LINKEDIN_CLIENT_SECRET")]);
  return id && secret ? { id: id.trim(), secret: secret.trim() } : null;
}

export function linkedinAuthUrl(clientId: string, state: string) {
  const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", clientId);
  u.searchParams.set("redirect_uri", LINKEDIN_REDIRECT);
  u.searchParams.set("state", state);
  u.searchParams.set("scope", SCOPES.join(" "));
  return u.toString();
}

export async function connectLinkedIn(tenantId: string, userId: string, code: string): Promise<LinkedInProfile> {
  const app = await linkedinApp(tenantId);
  if (!app) throw new Error("Enter the LinkedIn Client ID and Secret in Settings first.");
  const r = await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: LINKEDIN_REDIRECT, client_id: app.id, client_secret: app.secret }),
    cache: "no-store",
  });
  const t = (await r.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!r.ok || !t.access_token) throw new Error(t.error_description ?? `LinkedIn ${r.status}`);
  const me = await fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` }, cache: "no-store" });
  const u = (await me.json()) as { sub?: string; name?: string; message?: string };
  if (!me.ok || !u.sub) throw new Error(u.message ?? `LinkedIn profile ${me.status}`);
  const info: LinkedInProfile = {
    sub: u.sub,
    name: u.name ?? "LinkedIn profile",
    expiresAt: new Date(Date.now() + (t.expires_in ?? 5184000) * 1000).toISOString(),
    connectedAt: new Date().toISOString(),
  };
  await putSecret(tenantId, "LINKEDIN_TOKEN", t.access_token, userId);
  await putSecret(tenantId, "LINKEDIN_PROFILE", JSON.stringify(info), userId);
  return info;
}

export async function linkedinProfile(tenantId: string): Promise<LinkedInProfile | null> {
  const raw = await getSecret(tenantId, "LINKEDIN_PROFILE").catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LinkedInProfile;
  } catch {
    return null;
  }
}
