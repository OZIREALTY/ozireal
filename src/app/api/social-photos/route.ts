import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { copyStock, searchStock } from "@/server/social/stock";

/**
 * Free photos for social images (2026-12-13): Pixabay + Pexels together. GET ?q=&page=
 * searches; POST {id: "pb:123" | "px:456"} copies the chosen one into our bucket.
 * Signed-in staff only.
 */
export async function GET(req: NextRequest) {
  const s = await auth();
  if (!s?.user?.tenantId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 100);
  const page = Math.min(10, Math.max(1, Number(req.nextUrl.searchParams.get("page")) || 1));
  if (!q) return NextResponse.json({ photos: [], more: false });
  try {
    return NextResponse.json(await searchStock(s.user.tenantId, q, page));
  } catch {
    return NextResponse.json({ error: "Photo search failed. Try again in a minute." }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const s = await auth();
  const tenantId = s?.user?.tenantId;
  if (!tenantId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = typeof body.id === "string" ? body.id.slice(0, 40) : "";
  if (!/^(pb|px):\d+$/.test(id)) return NextResponse.json({ error: "No photo chosen." }, { status: 400 });
  try {
    const r = await copyStock(tenantId, id);
    return NextResponse.json({ ok: true, url: r.url, credit: r.credit, tags: "" });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
