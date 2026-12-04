import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { tenants } from "@/db/schema";
import { freeSlots, getRules } from "@/server/booking/slots";
import { calendarConnected } from "@/server/gcal/google";

/**
 * Free meeting times for the website (owner, 2026-12-04). Public: it reveals only which
 * half-hours are free, never what is in the calendar.
 */
export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(key)) return NextResponse.json({ error: "Unknown form" }, { status: 404 });
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.formKey, key)).limit(1);
  if (!t) return NextResponse.json({ error: "Unknown form" }, { status: 404 });
  if (!(await calendarConnected(t.id))) return NextResponse.json({ connected: false, days: [] });
  try {
    const rules = await getRules(t.id);
    return NextResponse.json({ connected: true, days: await freeSlots(t.id, new Date(), rules), topics: rules.topics, minutes: rules.minutes }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[booking] slots failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ connected: true, days: [], error: "The calendar did not answer." }, { status: 503 });
  }
}
