"use client";

import * as React from "react";
import Link from "next/link";
import { ZoomSvg } from "./zoom-svg";

const mercY = (lat: number) => (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 180) / Math.PI;

/**
 * A suburb and its neighbours, drawn from the SA Government boundaries, with pan and
 * zoom. Tapping a neighbour previews it in place (owner, 2026-12-06): it lights up, the
 * map moves to keep both in view, and a card shows its key facts with a link to its
 * guide. Arriving from a neighbour (?from=) outlines where you came from, with a way back.
 */
type Shape = { slug: string; name: string; shape: [number, number][][] };
type Facts = { gpoKm: number; population: number | null; median: number | null };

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
const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, "")}M` : `$${Math.round(n / 1000)}k`);

export function SuburbMap({ me, others }: { me: Shape; others: Shape[] }) {
  const [sel, setSel] = React.useState<Shape | null>(null);
  const [facts, setFacts] = React.useState<Facts | null>(null);
  const [from, setFrom] = React.useState<Shape | null>(null);

  React.useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("from");
    if (f) setFrom(others.find((o) => o.slug === f) ?? null);
  }, [others]);
  React.useEffect(() => {
    if (!sel) return setFacts(null);
    let live = true;
    setFacts(null);
    fetch(`/api/suburb-guide/${sel.slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!live || !j) return;
        const d = j.data;
        const ok = d.price?.median && (d.price.sales ?? 0) >= 5;
        setFacts({ gpoKm: d.gpoKm, population: d.census?.population ?? null, median: ok ? d.price.median : null });
      })
      .catch(() => {});
    return () => { live = false; };
  }, [sel]);

  const all = [me, ...others].flatMap((s) => s.shape.flat());
  const empty = !all.length;
  const minx = Math.min(...all.map((p) => p[0])), maxx = Math.max(...all.map((p) => p[0]));
  const miny = mercY(Math.min(...all.map((p) => p[1]))), maxy = mercY(Math.max(...all.map((p) => p[1])));
  const W = 1000;
  const k = W / (maxx - minx || 1);
  const H = Math.round((maxy - miny) * k) || 600;
  const pt = ([x, y]: [number, number]): [number, number] => [(x - minx) * k, (maxy - mercY(y)) * k];
  const path = (s: Shape) => s.shape.map((r) => `M${r.map((p) => pt(p).map((v) => v.toFixed(1)).join(",")).join("L")}Z`).join("");
  const box = (shapes: Shape[]) => {
    const ps = shapes.flatMap((s) => s.shape.flat()).map(pt);
    const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] as [number, number, number, number];
  };
  // Only a new selection moves the map; re-renders (e.g. facts arriving) must not.
  const focusKey = `${sel?.slug ?? ""}|${from?.slug ?? ""}`;
  const focus = React.useMemo(() => (sel ? box([me, sel]) : from ? box([me, from]) : box([me])), [focusKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mx, my] = pt(centroid(me));
  const near = (x: number, y: number) => Math.abs(x - mx) < W * 0.11 && Math.abs(y - my) < W * 0.035;

  if (empty) return null;
  return (
    <div className="sg-mapbox">
      <div className="sg-map-pills">
        <Link href={`/adelaide-suburbs?suburb=${me.slug}`} className="sg-map-back">← Adelaide map</Link>
        {from && <Link href={`/adelaide-suburbs/${from.slug}`} className="sg-map-back sg-map-back--alt">← Back to {from.name}</Link>}
      </div>
      <ZoomSvg base={[0, 0, W, H]} focus={focus} geo={{ minx, maxy, k }} className="sg-map" label={`Map of ${me.name} and neighbouring suburbs`}>
        {others.map((o) => (
          <path
            key={o.slug}
            d={path(o)}
            className={`sg-map-nb${sel?.slug === o.slug ? " is-sel" : ""}${from?.slug === o.slug ? " is-from" : ""}`}
            onClick={() => setSel(sel?.slug === o.slug ? null : o)}
            role="button"
            aria-label={`Preview ${o.name}`}
          />
        ))}
        <path d={path(me)} className="sg-map-me" />
        {others.map((o) => {
          const [x, y] = pt(centroid(o));
          if (near(x, y)) return null;
          return (
            <text key={`t${o.slug}`} x={x} y={y} className={`sg-map-lbl${sel?.slug === o.slug ? " is-sel" : ""}`}>
              {from?.slug === o.slug ? `${o.name} (you came from)` : o.name}
            </text>
          );
        })}
        <text x={mx} y={my} className="sg-map-me-lbl">
          {me.name}
        </text>
      </ZoomSvg>
      {sel && (
        <div className="sg-peek" role="dialog" aria-label={sel.name}>
          <button type="button" className="sg-peek-x" onClick={() => setSel(null)} aria-label="Close">✕</button>
          <b>{sel.name}</b>
          <span className="sg-peek-sub">Next to {me.name}</span>
          <div className="sg-peek-kp">
            <span>📍 {facts ? `${facts.gpoKm} km to city` : "…"}</span>
            <span>👥 {facts?.population != null ? facts.population.toLocaleString("en-AU") : facts ? "—" : "…"}</span>
            <span>🏠 {facts?.median ? money(facts.median) : facts ? "—" : "…"}</span>
          </div>
          <Link href={`/adelaide-suburbs/${sel.slug}?from=${me.slug}`} className="sg-peek-go">Open {sel.name} guide →</Link>
        </div>
      )}
    </div>
  );
}
