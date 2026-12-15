import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { auth } from "@/auth";
import { gbpAuthUrl } from "@/server/social/gbp";

/** Connect Google Business: send the signed-in owner to Google's consent page. */
export async function GET() {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  const s = await auth();
  if (!s?.user?.tenantId) return NextResponse.redirect(new URL("/login", base));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(gbpAuthUrl(state));
  res.cookies.set("gbp_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/social", maxAge: 600 });
  return res;
}
