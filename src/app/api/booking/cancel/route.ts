import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { systemTenantId } from "@/db";
import { BookingError, cancelBooking } from "@/server/booking/book";

/** Cancel a meeting from the private link in either email (owner, 2026-12-04). */
export const dynamic = "force-dynamic";

const input = z.object({ token: z.string().min(20).max(64), reason: z.string().max(500).default("") }).strict();

export async function POST(req: NextRequest) {
  const r = input.safeParse(await req.json().catch(() => null));
  if (!r.success) return NextResponse.json({ error: "This link is not valid." }, { status: 400 });
  try {
    const out = await cancelBooking(await systemTenantId(), r.data.token, r.data.reason);
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("[booking] cancel failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "We could not cancel it. Please phone the office." }, { status: 500 });
  }
}
