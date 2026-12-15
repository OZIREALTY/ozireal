import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { connectGbp } from "@/server/social/gbp";

/** Google sends the owner back here after Connect; the sign-in is stored encrypted. */
export async function GET(req: NextRequest) {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  const back = (q: string) => NextResponse.redirect(new URL(`/settings?tab=connections&${q}`, base));
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  const userId = s?.user?.id;
  if (!tenantId || !userId) return NextResponse.redirect(new URL("/login", base));
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  if (req.nextUrl.searchParams.get("error")) return back("google=cancelled");
  if (!state || state !== req.cookies.get("gbp_state")?.value || !code) return back("google=failed");
  try {
    await connectGbp(tenantId, userId, code);
    const res = back("google=connected");
    res.cookies.delete({ name: "gbp_state", path: "/api/social" });
    return res;
  } catch (e) {
    console.error("[gbp-connect]", e instanceof Error ? e.message : e);
    return back(`google=failed&why=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 160) : "unknown")}`);
  }
}
