import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { connectLinkedIn } from "@/server/social/linkedin";

/** LinkedIn sends the owner back here after Connect; the token is stored encrypted. */
export async function GET(req: NextRequest) {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  const back = (q: string) => NextResponse.redirect(new URL(`/settings?tab=connections&${q}`, base));
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  const userId = s?.user?.id;
  if (!tenantId || !userId) return NextResponse.redirect(new URL("/login", base));
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  if (req.nextUrl.searchParams.get("error")) return back("linkedin=cancelled");
  if (!state || state !== req.cookies.get("li_state")?.value || !code) return back("linkedin=failed");
  try {
    await connectLinkedIn(tenantId, userId, code);
    const res = back("linkedin=connected");
    res.cookies.delete({ name: "li_state", path: "/api/social" });
    return res;
  } catch (e) {
    console.error("[linkedin-connect]", e instanceof Error ? e.message : e);
    return back(`linkedin=failed&why=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 160) : "unknown")}`);
  }
}
