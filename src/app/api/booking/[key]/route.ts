import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { tenants } from "@/db/schema";
import { ingestThrough } from "@/server/intake";
import { webFormPayload } from "@/server/intake/adapters/web-form";
import { verifyFormToken } from "@/server/intake/form-token";
import { checkRateLimit } from "@/server/intake/rate-limit";
import { BOOKING_FORM_NAME, BookingError, createBooking } from "@/server/booking/book";
import { slotStillFree, whenLabel } from "@/server/booking/slots";

/**
 * Book a free meeting (owner, 2026-12-04). The same defences as /api/forms/[key]
 * (signed token pinned to the consent wording, single-use nonce, honeypot, rate limit,
 * size cap), and the person lands in the CRM through the same web-form adapter, so the
 * contact, interaction and consent provenance are recorded exactly as for any enquiry.
 */
export const dynamic = "force-dynamic";

const body = z
  .object({
    token: z.string().min(10).max(512),
    website: z.string().max(500).default(""),
    start: z.string().datetime(),
    topic: z.string().trim().min(1, "Choose a topic").max(80),
    note: z.string().trim().min(3, "Tell us a little about it").max(3000),
    firstName: z.string().trim().min(1, "First name is required").max(80),
    lastName: z.string().trim().min(1, "Last name is required").max(80),
    email: z.string().trim().email("Enter a valid email").max(200),
    phone: z.string().trim().min(6, "Enter a phone number").max(30),
    consentWording: z.string().max(2000).default(""),
  })
  .strict();

function clientIp(req: NextRequest) {
  const xff = req.headers.get("x-forwarded-for");
  return xff ? xff.split(",").map((s) => s.trim()).pop() || null : null;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(key)) return NextResponse.json({ error: "Unknown form" }, { status: 404 });
  const [t] = await db.select({ id: tenants.id }).from(tenants).where(eq(tenants.formKey, key)).limit(1);
  if (!t) return NextResponse.json({ error: "Unknown form" }, { status: 404 });

  const text = await req.text();
  if (text.length > 16 * 1024) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let b: z.infer<typeof body>;
  try {
    const r = body.safeParse(JSON.parse(text));
    if (!r.success) return NextResponse.json({ error: "Some fields need attention.", fieldErrors: r.error.flatten().fieldErrors }, { status: 422 });
    b = r.data;
  } catch {
    return NextResponse.json({ error: "Malformed submission" }, { status: 400 });
  }
  if (b.website.trim()) return NextResponse.json({ ok: true });

  const ip = clientIp(req);
  if (!(await checkRateLimit(ip, t.id)).allowed) return NextResponse.json({ error: "Too many requests. Please try again shortly." }, { status: 429 });
  const token = verifyFormToken(b.token, key, b.consentWording);
  if (!token.ok) return NextResponse.json({ error: "This form has expired. Please reload the page and try again." }, { status: 403 });

  const start = new Date(b.start);
  if (!(await slotStillFree(t.id, start).catch(() => false))) {
    return NextResponse.json({ error: "That time has just been taken. Please pick another.", taken: true }, { status: 409 });
  }

  const parsed = webFormPayload.safeParse({
    firstName: b.firstName,
    lastName: b.lastName,
    email: b.email,
    phone: b.phone,
    message: [`Booked a free meeting (${BOOKING_FORM_NAME})`, "", `When: ${whenLabel(start)} (Adelaide time)`, `Topic: ${b.topic}`, `Anything we should know: ${b.note}`].join("\n"),
    listingRef: null,
    formName: BOOKING_FORM_NAME,
    marketingOptIn: false,
    consentWording: b.consentWording,
    ipAddress: ip,
    nonce: token.nonce,
    submittedAt: new Date(),
  });
  if (!parsed.success) return NextResponse.json({ error: "Some fields need attention.", fieldErrors: parsed.error.flatten().fieldErrors }, { status: 422 });

  try {
    const lead = await ingestThrough("web_form", parsed.data, t.id);
    if (lead.duplicate) return NextResponse.json({ ok: true, already: true });
    const booked = await createBooking(t.id, lead.contactId, {
      newContact: lead.resolution === "new",
      start,
      topic: b.topic,
      note: b.note,
      firstName: b.firstName,
      lastName: b.lastName,
      email: b.email,
      phone: b.phone,
    });
    return NextResponse.json({ ok: true, when: booked.when, meetUrl: booked.meetUrl });
  } catch (e) {
    if (e instanceof BookingError) return NextResponse.json({ error: e.message, taken: true }, { status: 409 });
    console.error("[booking] failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "We could not book that. Please phone the office." }, { status: 500 });
  }
}
