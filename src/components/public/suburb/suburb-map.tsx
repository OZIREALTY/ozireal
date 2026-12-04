import Link from "next/link";

/**
 * A small map of a suburb and its neighbours, drawn from the SA Government boundaries
 * (simplified at build time). Plain SVG, rendered on the server: no map service, no
 * JavaScript, and every neighbour is a link to its own guide.
 */
type Shape = { slug: string; name: string; shape: [number, number][][] };

export function SuburbMap({ me, others }: { me: Shape; others: Shape[] }) {
  const all = [me, ...others].flatMap((s) => s.shape.flat());
  if (!all.length) return null;
  const minx = Math.min(...all.map((p) => p[0])), maxx = Math.max(...all.map((p) => p[0]));
  const miny = Math.min(...all.map((p) => p[1])), maxy = Math.max(...all.map((p) => p[1]));
  const W = 600, H = 340;
  const k = Math.min(W / (maxx - minx || 1), H / (maxy - miny || 1)) * 0.96;
  const ox = (W - (maxx - minx) * k) / 2, oy = (H - (maxy - miny) * k) / 2;
  const pt = ([x, y]: [number, number]) => `${(ox + (x - minx) * k).toFixed(1)},${(oy + (maxy - y) * k).toFixed(1)}`;
  const path = (s: Shape) => s.shape.map((r) => `M${r.map(pt).join("L")}Z`).join("");
  const centre = (s: Shape) => {
    const r = s.shape.flat();
    const c: [number, number] = [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
    return pt(c).split(",").map(Number);
  };
  return (
    <svg className="sg-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Map of ${me.name} and neighbouring suburbs`}>
      {others.map((o) => (
        <Link key={o.slug} href={`/adelaide-suburbs/${o.slug}`} aria-label={o.name}>
          <path d={path(o)} className="sg-map-nb" />
        </Link>
      ))}
      <path d={path(me)} className="sg-map-me" />
      {others.map((o) => {
        const [x, y] = centre(o);
        return (
          <text key={`t${o.slug}`} x={x} y={y} className="sg-map-lbl">
            {o.name}
          </text>
        );
      })}
      {(() => {
        const [x, y] = centre(me);
        return (
          <text x={x} y={y} className="sg-map-me-lbl">
            {me.name}
          </text>
        );
      })()}
    </svg>
  );
}
