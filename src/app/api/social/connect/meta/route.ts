import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { auth } from "@/auth";
import { metaApp, metaAuthUrl } from "@/server/social/meta";

/** Connect Facebook + Instagram: send the signed-in owner to Meta's consent page. */
export async function GET() {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  if (!tenantId) return NextResponse.redirect(new URL("/login", base));
  const app = await metaApp(tenantId);
  if (!app) return NextResponse.redirect(new URL("/settings?tab=connections&meta=needs-keys", base));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(metaAuthUrl(app.id, state));
  res.cookies.set("meta_state", state, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/social", maxAge: 600 });
  return res;
}
