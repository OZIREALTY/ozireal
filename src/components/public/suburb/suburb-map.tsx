"use client";

import Link from "next/link";
import { ZoomSvg } from "./zoom-svg";

/**
 * A suburb and its neighbours, drawn from the SA Government boundaries (simplified at
 * build time), with pan and zoom (owner, 2026-12-05). Each neighbour links to its own
 * guide. The selected suburb's name is drawn last with a white outline, and neighbour
 * names that would sit on top of it are left off, so it is always readable.
 */
type Shape = { slug: string; name: string; shape: [number, number][][] };

/** Area-weighted centre of the largest ring: sits inside the shape far more often than a vertex average. */
function centroid(s: Shape): [number, number] {
  const ring = [...s.shape].sort((a, b) => b.length - a.length)[0] ?? [];
  let a = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    a += f;
    x += (ring[j][0] + ring[i][0]) * f;
    y += (ring[j][1] + ring[i][1]) * f;
  }
  if (Math.abs(a) < 1e-12) return ring[0] ?? [0, 0];
  return [x / (3 * a), y / (3 * a)];
}

export function SuburbMap({ me, others }: { me: Shape; others: Shape[] }) {
  const all = [me, ...others].flatMap((s) => s.shape.flat());
  if (!all.length) return null;
  const minx = Math.min(...all.map((p) => p[0])), maxx = Math.max(...all.map((p) => p[0]));
  const miny = Math.min(...all.map((p) => p[1])), maxy = Math.max(...all.map((p) => p[1]));
  const W = 1000;
  const k = W / (maxx - minx || 1);
  const H = Math.round((maxy - miny) * k) || 600;
  const pt = ([x, y]: [number, number]): [number, number] => [(x - minx) * k, (maxy - y) * k];
  const path = (s: Shape) => s.shape.map((r) => `M${r.map((p) => pt(p).map((v) => v.toFixed(1)).join(",")).join("L")}Z`).join("");
  const [mx, my] = pt(centroid(me));
  const meBox = (() => {
    const ps = me.shape.flat().map(pt);
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] as [number, number, number, number];
  })();
  const near = (x: number, y: number) => Math.abs(x - mx) < W * 0.11 && Math.abs(y - my) < W * 0.035;

  return (
    <div className="sg-mapbox">
      <Link href={`/adelaide-suburbs?suburb=${me.slug}`} className="sg-map-back">← Adelaide map</Link>
    <ZoomSvg base={[0, 0, W, H]} focus={meBox} className="sg-map" label={`Map of ${me.name} and neighbouring suburbs`}>
      {others.map((o) => (
        <Link key={o.slug} href={`/adelaide-suburbs/${o.slug}`} aria-label={o.name}>
          <path d={path(o)} className="sg-map-nb" />
        </Link>
      ))}
      <path d={path(me)} className="sg-map-me" />
      {others.map((o) => {
        const [x, y] = pt(centroid(o));
        if (near(x, y)) return null;
        return (
          <text key={`t${o.slug}`} x={x} y={y} className="sg-map-lbl">
            {o.name}
          </text>
        );
      })}
      <text x={mx} y={my} className="sg-map-me-lbl">
        {me.name}
      </text>
    </ZoomSvg>
    </div>
  );
}
