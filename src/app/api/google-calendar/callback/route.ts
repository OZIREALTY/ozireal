import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { exchangeCode } from "@/server/gcal/google";
import { putSecret } from "@/server/secrets";

/** Google sends the owner back here after Connect; the sign-in is stored encrypted. */
export async function GET(req: NextRequest) {
  const base = process.env.AUTH_URL ?? "https://crm.ozirealty.com.au";
  const back = (q: string) => NextResponse.redirect(new URL(`/settings?${q}`, base));
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  const userId = s?.user?.id;
  if (!tenantId || !userId) return NextResponse.redirect(new URL("/login", base));
  const state = req.nextUrl.searchParams.get("state");
  const code = req.nextUrl.searchParams.get("code");
  if (req.nextUrl.searchParams.get("error")) return back("calendar=cancelled");
  if (!state || state !== req.cookies.get("gcal_state")?.value || !code) return back("calendar=failed");
  try {
    const { refreshToken } = await exchangeCode(code);
    if (!refreshToken) return back("calendar=failed");
    await putSecret(tenantId, "GOOGLE_CALENDAR_REFRESH_TOKEN", refreshToken, userId);
    const res = back("calendar=connected");
    res.cookies.delete({ name: "gcal_state", path: "/api/google-calendar" });
    return res;
  } catch {
    return back("calendar=failed");
  }
}
