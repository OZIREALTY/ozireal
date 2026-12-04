import { getSecret } from "@/server/secrets";

/**
 * Google Calendar for website meeting bookings (owner, 2026-12-04). Same OAuth client as
 * Google Contacts (the Search Console project, audience Internal); the long-lived sign-in
 * from Connect is a tenant secret, encrypted at rest. Plain fetch, no Google SDK.
 *
 * Scopes: free/busy (to offer only free times) and events (to create and cancel the
 * meeting with its Meet link). Nothing else in the calendar is read.
 */
export const SCOPES = [
  "https://www.googleapis.com/auth/calendar.freebusy",
  "https://www.googleapis.com/auth/calendar.events",
].join(" ");
const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/calendar/v3";

function client() {
  const id = process.env.GOOGLE_CONTACTS_CLIENT_ID;
  const secret = process.env.GOOGLE_CONTACTS_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Google is not set up on the server.");
  return { id, secret };
}

export function redirectUri() {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  return `${base.replace(/\/$/, "")}/api/google-calendar/callback`;
}

export function authUrl(state: string) {
  const qs = new URLSearchParams({
    client_id: client().id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH}?${qs}`;
}

export async function exchangeCode(code: string): Promise<{ refreshToken: string | null }> {
  const { id, secret } = client();
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: id, client_secret: secret, redirect_uri: redirectUri(), grant_type: "authorization_code" }),
  });
  const j = (await r.json()) as { access_token?: string; refresh_token?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(j.error_description ?? "Google did not accept the sign-in.");
  return { refreshToken: j.refresh_token ?? null };
}

export async function calendarConnected(tenantId: string) {
  return !!(await getSecret(tenantId, "GOOGLE_CALENDAR_REFRESH_TOKEN").catch(() => null));
}

async function accessToken(tenantId: string) {
  const refresh = await getSecret(tenantId, "GOOGLE_CALENDAR_REFRESH_TOKEN");
  if (!refresh) throw new Error("Google Calendar is not connected yet.");
  const { id, secret } = client();
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ refresh_token: refresh, client_id: id, client_secret: secret, grant_type: "refresh_token" }),
  });
  const j = (await r.json()) as { access_token?: string; error?: string };
  if (!r.ok || !j.access_token) {
    throw new Error(j.error === "invalid_grant" ? "Google disconnected the calendar. Press Connect again." : "Google did not answer.");
  }
  return j.access_token;
}

/** Busy periods in the primary calendar between two instants. */
export async function busyBetween(tenantId: string, from: Date, to: Date): Promise<{ start: Date; end: Date }[]> {
  const token = await accessToken(tenantId);
  const r = await fetch(`${API}/freeBusy`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ timeMin: from.toISOString(), timeMax: to.toISOString(), items: [{ id: "primary" }] }),
  });
  if (!r.ok) throw new Error(`Google Calendar answered ${r.status}.`);
  const j = (await r.json()) as { calendars?: { primary?: { busy?: { start: string; end: string }[] } } };
  return (j.calendars?.primary?.busy ?? []).map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
}

/** Create the meeting in the primary calendar with a Google Meet link. Google sends no invites: our own emails do. */
export async function createMeeting(
  tenantId: string,
  m: { requestId: string; summary: string; description: string; start: Date; end: Date; attendeeEmail: string; attendeeName: string },
): Promise<{ eventId: string; meetUrl: string | null }> {
  const token = await accessToken(tenantId);
  const r = await fetch(`${API}/calendars/primary/events?conferenceDataVersion=1&sendUpdates=none`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      summary: m.summary,
      description: m.description,
      start: { dateTime: m.start.toISOString(), timeZone: "Australia/Adelaide" },
      end: { dateTime: m.end.toISOString(), timeZone: "Australia/Adelaide" },
      attendees: [{ email: m.attendeeEmail, displayName: m.attendeeName }],
      conferenceData: { createRequest: { requestId: m.requestId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
      reminders: { useDefault: true },
    }),
  });
  const j = (await r.json()) as { id?: string; hangoutLink?: string; error?: { message?: string } };
  if (!r.ok || !j.id) throw new Error(j.error?.message ?? `Google Calendar answered ${r.status}.`);
  return { eventId: j.id, meetUrl: j.hangoutLink ?? null };
}

/** Remove the meeting. Already gone counts as done. */
export async function deleteMeeting(tenantId: string, eventId: string) {
  const token = await accessToken(tenantId);
  const r = await fetch(`${API}/calendars/primary/events/${encodeURIComponent(eventId)}?sendUpdates=none`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${token}` },
  });
  if (!r.ok && r.status !== 404 && r.status !== 410) throw new Error(`Google Calendar answered ${r.status}.`);
}
