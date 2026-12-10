import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { auth } from "@/auth";
import { linkedinApp, linkedinAuthUrl } from "@/server/social/linkedin";

/** Connect LinkedIn: send the signed-in owner to LinkedIn's consent page. */
export async function GET() {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  if (!tenantId) return NextResponse.redirect(new URL("/login", base));
  const app = await linkedinApp(tenantId);
  if (!app) return NextResponse.redirect(new URL("/settings?tab=connections&linkedin=needs-keys", base));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(linkedinAuthUrl(app.id, state));
  res.cookies.set("li_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/social", maxAge: 600 });
  return res;
}
