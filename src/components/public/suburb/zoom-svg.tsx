"use client";

import * as React from "react";

/**
 * A pan-and-zoom SVG (owner, 2026-12-05): mouse wheel, drag, two-finger pinch on phones,
 * and + / − / reset buttons. `focus` animates the view to a box (e.g. a tapped suburb).
 * A drag never counts as a click, so panning doesn't select a suburb by accident.
 *
 * Page scrolling always wins (owner, 2026-12-05, "the hand on the map" bug): on a phone
 * one finger scrolls the page and two fingers move (any direction) or zoom the map; on a computer the
 * wheel scrolls the page and Ctrl + wheel zooms. A short hint says so when needed. The
 * pointer is only captured once a real drag starts, so taps reach the suburb underneath.
 */
type Box = [number, number, number, number];
/** How map units relate to longitude / Mercator latitude (degrees): x = (lon - minx) * k, y = (maxy - mercY) * k. */
export type Geo = { minx: number; maxy: number; k: number };

/**
 * A light street map under the suburbs (owner, 2026-12-06): OpenStreetMap's own tiles,
 * greyed out in CSS (CARTO's free tiles now need a paid key), placed in the map's own units so they pan and zoom with it. The
 * tile zoom follows the view; only the tiles in sight load.
 */
function Tiles({ geo, vb, px }: { geo: Geo; vb: Box; px: [number, number] }) {
  if (!px[0] || !px[1]) return null;
  const u = Math.max(vb[2] / px[0], vb[3] / px[1]);
  const vw = u * px[0], vh = u * px[1];
  const x0 = vb[0] + vb[2] / 2 - vw / 2, y0 = vb[1] + vb[3] / 2 - vh / 2;
  const degPerPx = u / geo.k;
  const z = Math.max(6, Math.min(18, Math.ceil(-0.3 + Math.log2(360 / (256 * degPerPx)))));
  const deg = 360 / 2 ** z, size = deg * geo.k;
  const lon0 = x0 / geo.k + geo.minx, lon1 = (x0 + vw) / geo.k + geo.minx;
  const my0 = geo.maxy - y0 / geo.k, my1 = geo.maxy - (y0 + vh) / geo.k;
  const tx0 = Math.floor((lon0 + 180) / deg), tx1 = Math.floor((lon1 + 180) / deg);
  const ty0 = Math.floor((180 - my0) / deg), ty1 = Math.floor((180 - my1) / deg);
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 80) return null;
  const out: React.ReactNode[] = [];
  for (let tx = tx0; tx <= tx1; tx++)
    for (let ty = ty0; ty <= ty1; ty++)
      out.push(
        <image
          key={`${z}/${tx}/${ty}`}
          href={`https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`}
          x={(tx * deg - 180 - geo.minx) * geo.k}
          y={(geo.maxy - (180 - ty * deg)) * geo.k}
          width={size * 1.004}
          height={size * 1.004}
          preserveAspectRatio="none"
        />,
      );
  return <g className="zm-tiles" aria-hidden="true">{out}</g>;
}

export function ZoomSvg({
  base,
  focus,
  className,
  label,
  children,
  maxZoom = 12,
  geo,
}: {
  base: Box;
  focus?: Box | null;
  className?: string;
  label: string;
  children: React.ReactNode;
  maxZoom?: number;
  geo?: Geo;
}) {
  const ref = React.useRef<SVGSVGElement>(null);
  const [vb, setVb] = React.useState<Box>(base);
  const vbRef = React.useRef(vb);
  vbRef.current = vb;
  const pointers = React.useRef(new Map<number, { x: number; y: number }>());
  const moved = React.useRef(0);
  const anim = React.useRef<number | null>(null);
  const dragging = React.useRef(false);
  const [hint, setHint] = React.useState<string | null>(null);
  const hintT = React.useRef<number | undefined>(undefined);
  const showHint = (t: string) => {
    setHint(t);
    window.clearTimeout(hintT.current);
    hintT.current = window.setTimeout(() => setHint(null), 1400);
  };
  // Screen width of the map, so labels and lines can be sized in real pixels at any zoom.
  const [px, setPx] = React.useState<[number, number]>([0, 0]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setPx([r.width, r.height]); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const clamp = React.useCallback(
    (b: Box): Box => {
      const minW = base[2] / maxZoom;
      let [x, y, w, h] = b;
      if (w < minW) { const k = minW / w; x -= ((k - 1) * w) / 2; y -= ((k - 1) * h) / 2; w *= k; h *= k; }
      if (w > base[2] * 1.2) { const k = (base[2] * 1.2) / w; x += ((1 - k) * w) / 2; y += ((1 - k) * h) / 2; w *= k; h *= k; }
      x = Math.min(Math.max(x, base[0] - w * 0.5), base[0] + base[2] - w * 0.5);
      y = Math.min(Math.max(y, base[1] - h * 0.5), base[1] + base[3] - h * 0.5);
      return [x, y, w, h];
    },
    [base, maxZoom],
  );

  const animateTo = React.useCallback(
    (target: Box) => {
      if (anim.current) cancelAnimationFrame(anim.current);
      const from = vbRef.current, t0 = performance.now(), dur = 420;
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        setVb(from.map((v, i) => v + (target[i] - v) * e) as Box);
        if (p < 1) anim.current = requestAnimationFrame(step);
      };
      anim.current = requestAnimationFrame(step);
    },
    [],
  );

  const hadFocus = React.useRef(false);
  React.useEffect(() => {
    if (!focus) {
      if (hadFocus.current) animateTo(base);
      hadFocus.current = false;
      return;
    }
    hadFocus.current = true;
    const [x, y, w, h] = focus;
    const pad = Math.max(w, h) * 0.6 + base[2] * 0.01;
    animateTo(clamp([x - pad, y - pad, w + pad * 2, h + pad * 2]));
  }, [focus, animateTo, clamp, base]);

  /** Screen pixels → SVG units at the current view (preserveAspectRatio meet). */
  const unit = () => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(vbRef.current[2] / r.width, vbRef.current[3] / r.height);
  };
  const toSvg = (cx: number, cy: number) => {
    const r = ref.current!.getBoundingClientRect(), u = unit();
    const [x, y, w, h] = vbRef.current;
    return [x + w / 2 + (cx - (r.left + r.width / 2)) * u, y + h / 2 + (cy - (r.top + r.height / 2)) * u];
  };
  const zoomAt = (k: number, px: number, py: number) => {
    const [x, y, w, h] = vbRef.current;
    setVb(clamp([px - (px - x) * k, py - (py - y) * k, w * k, h * k]));
  };

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) {
        showHint("Hold Ctrl and scroll to zoom the map");
        return;
      }
      e.preventDefault();
      const [px, py] = toSvg(e.clientX, e.clientY);
      zoomAt(e.deltaY > 0 ? 1.18 : 1 / 1.18, px, py);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const onDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) { moved.current = 0; dragging.current = false; }
    if (pointers.current.size === 2) setHint(null);
  };
  const onMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      const step = Math.abs(e.clientX - prev.x) + Math.abs(e.clientY - prev.y);
      moved.current += step;
      if (e.pointerType !== "mouse") {
        // One finger belongs to the page, as on standard phone maps (owner, 2026-12-06):
        // the page scrolls and the map dims with "use two fingers" until two fingers land.
        if (moved.current > 10) showHint("Use two fingers to move the map");
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        return;
      }
      if (!dragging.current) {
        if (moved.current < 5) { pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); return; }
        dragging.current = true;
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      }
      const u = unit(), dx = (e.clientX - prev.x) * u, dy = (e.clientY - prev.y) * u;
      const [x, y, w, h] = vbRef.current;
      setVb(clamp([x - dx, y - dy, w, h]));
    } else if (pts.length === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 0 && d1 > 0) {
        // Two fingers: move in any direction (the midpoint) and pinch to zoom, together.
        const u = unit();
        const mdx = ((e.clientX + other.x) / 2 - (prev.x + other.x) / 2) * u;
        const mdy = ((e.clientY + other.y) / 2 - (prev.y + other.y) / 2) * u;
        const [x, y, w, h] = vbRef.current;
        vbRef.current = clamp([x - mdx, y - mdy, w, h]);
        const [px, py] = toSvg((e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
        zoomAt(d0 / d1, px, py);
      }
      dragging.current = true;
      moved.current += 20;
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) dragging.current = false;
  };
  const [cam, setCam] = React.useState(false);
  /** Move the view by a share of its width/height (the arrow buttons). */
  const nudge = (fx: number, fy: number) => {
    const [x, y, w, h] = vbRef.current;
    animateTo(clamp([x + w * fx, y + h * fy, w, h]));
  };
  const centre = () => { const [x, y, w, h] = vbRef.current; return [x + w / 2, y + h / 2]; };

  return (
    <div className={`zm ${className ?? ""}`}>
      <svg
        ref={ref}
        viewBox={vb.join(" ")}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={label}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClickCapture={(e) => { if (dragging.current || moved.current > 12) { e.preventDefault(); e.stopPropagation(); } }}
        style={{ touchAction: "pan-x pan-y" }}
      >
        {geo && <Tiles geo={geo} vb={vb} px={px} />}
        <g style={{ ["--zoom" as string]: String(base[2] / vb[2]), ["--u" as string]: String(px[0] && px[1] ? Math.max(vb[2] / px[0], vb[3] / px[1]) : 1) }}>{children}</g>
      </svg>
      {vb[2] < base[2] * 0.9 && (
        <button type="button" className="zm-back" onClick={() => animateTo(base)}>
          ← Whole map
        </button>
      )}
      {hint && <div className="zm-hint" role="status">{hint}</div>}
      {geo && <div className="zm-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · Suburbs: Government of South Australia</div>}
      {/* Map controls (owner, 2026-12-06): one round button that fans out arrows and zoom. */}
      <div className={`zm-cam${cam ? " open" : ""}`}>
        <button type="button" className="d up" aria-label="Move map up" onClick={() => nudge(0, -0.3)}><Chev r={0} /></button>
        <button type="button" className="d zi" aria-label="Zoom in" onClick={() => { const [cx, cy] = centre(); zoomAt(1 / 1.5, cx, cy); }}><Line plus /></button>
        <button type="button" className="d lf" aria-label="Move map left" onClick={() => nudge(-0.3, 0)}><Chev r={-90} /></button>
        <button type="button" className="d rt" aria-label="Move map right" onClick={() => nudge(0.3, 0)}><Chev r={90} /></button>
        <button type="button" className="d dn" aria-label="Move map down" onClick={() => nudge(0, 0.3)}><Chev r={180} /></button>
        <button type="button" className="d zo" aria-label="Zoom out" onClick={() => { const [cx, cy] = centre(); zoomAt(1.5, cx, cy); }}><Line /></button>
        <button type="button" className="main" aria-label="Map controls" aria-expanded={cam} onClick={() => setCam(!cam)}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3" /></svg>
        </button>
      </div>
    </div>
  );
}

const Chev = ({ r }: { r: number }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" style={{ transform: `rotate(${r}deg)` }}><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
const Line = ({ plus }: { plus?: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 24 24"><path d={plus ? "M5 12h14M12 5v14" : "M5 12h14"} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
);

/** The bounding box of an SVG path made of M/L/Z commands with absolute coordinates. */
export function pathBox(d: string): Box {
  const n = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i + 1 < n.length; i += 2) {
    x0 = Math.min(x0, n[i]); x1 = Math.max(x1, n[i]);
    y0 = Math.min(y0, n[i + 1]); y1 = Math.max(y1, n[i + 1]);
  }
  return [x0, y0, x1 - x0 || 1, y1 - y0 || 1];
}
