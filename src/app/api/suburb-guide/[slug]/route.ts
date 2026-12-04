import { NextResponse } from "next/server";
import { suburbProfile, suburbShapes } from "@/server/public/suburb-profiles";
import { newHomesNear } from "@/server/public/new-homes-nearby";

/**
 * One suburb's guide data for the explorer (owner, 2026-12-05): the same government
 * figures the guide page shows, read through the public projection. Cached at the edge.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const p = await suburbProfile(slug);
  if (!p) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { shape: _shape, ...data } = p.data;
  void _shape;
  const [nb, projects] = await Promise.all([
    suburbShapes(p.data.neighbours).catch(() => []),
    newHomesNear({ name: p.name, lat: p.data.lat, lng: p.data.lng }).catch(() => []),
  ]);
  return NextResponse.json(
    { slug: p.slug, name: p.name, postcode: p.postcode, data: { ...data, shape: [] }, neighbours: nb.map((n) => ({ slug: n.slug, name: n.name })), projects },
    { headers: { "cache-control": "public, max-age=600, s-maxage=3600" } },
  );
}
