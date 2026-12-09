"use client";

import * as React from "react";
import Link from "next/link";
import type { ExplorerSuburb, MapGeo } from "@/server/public/suburb-profiles";
import { load, store, Shortlist, type SavedSuburb } from "./suburb-bar";
import { ZoomSvg, pathBox } from "./zoom-svg";
import { SuburbSections, SuburbHeader } from "./suburb-detail";
import type { SuburbData } from "@/server/public/suburb-profiles";
import type { NearbyProject } from "@/server/public/new-homes-nearby";

type Detail = { slug: string; name: string; postcode: string; data: SuburbData; neighbours: { slug: string; name: string }[]; projects: NearbyProject[] };

/**
 * Adelaide suburb explorer (owner, 2026-12-05, approved preview): a map coloured by a
 * chosen measure, tap for a summary, a shortlist, and a "Find my suburb" quiz. Every
 * figure is the government data already on the suburb guides; nothing is estimated.
 */
type Layer = "price" | "train" | "school" | "renting";
const LAYERS: { k: Layer; l: string }[] = [
  { k: "price", l: "💰 Price" },
  { k: "train", l: "🚆 Train" },
  { k: "school", l: "🏫 Schools" },
  { k: "renting", l: "👥 Renters %" },
];
const SCALES: Record<Layer, { stops: number[]; labels: string[]; title: string; invert?: boolean }> = {
  price: { stops: [700000, 850000, 1000000, 1300000], labels: ["under $700k", "$700k–850k", "$850k–1M", "$1M–1.3M", "over $1.3M"], title: "Median house sale" },
  train: { stops: [0.8, 1.5, 3, 6], labels: ["under 800 m", "0.8–1.5 km", "1.5–3 km", "3–6 km", "over 6 km"], title: "Nearest train station", invert: true },
  school: { stops: [0.6, 1, 1.5, 2.5], labels: ["under 600 m", "0.6–1 km", "1–1.5 km", "1.5–2.5 km", "over 2.5 km"], title: "Nearest gov. primary school", invert: true },
  renting: { stops: [20, 30, 40, 50], labels: ["under 20%", "20–30%", "30–40%", "40–50%", "over 50%"], title: "Homes rented (2021 Census)" },
};
const COLOURS = ["#e3edf9", "#b9d0ef", "#7fa6df", "#3f6fc4", "#163e8f"];
const money = (n: number | null) => (n ? (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, "")}M` : `$${Math.round(n / 1000)}k`) : "—");
const val = (s: ExplorerSuburb, l: Layer) => (l === "price" ? s.median : l === "train" ? s.trainKm : l === "school" ? s.primaryKm : s.renting);
function colour(v: number | null, l: Layer) {
  if (v == null) return "#eeeae4";
  const sc = SCALES[l];
  let i = sc.stops.findIndex((x) => v < x);
  if (i === -1) i = sc.stops.length;
  return COLOURS[sc.invert ? COLOURS.length - 1 - i : i];
}
const toSaved = (s: ExplorerSuburb): SavedSuburb => ({ slug: s.slug, name: s.name, median: s.median, gpoKm: s.gpoKm, school: s.primary });

export function Explorer({ w, h, geo, items, formKey }: { w: number; h: number; geo: MapGeo; items: ExplorerSuburb[]; formKey: string | null }) {
  const [layer, setLayer] = React.useState<Layer>("price");
  const [sel, setSel] = React.useState<ExplorerSuburb | null>(null);
  const [q, setQ] = React.useState("");
  const [mode, setMode] = React.useState<"map" | "quiz">("map");
  const [bump, setBump] = React.useState(0);
  const [saved, setSaved] = React.useState<SavedSuburb[]>([]);
  const [sheet, setSheet] = React.useState(false);
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const detailRef = React.useRef<HTMLDivElement>(null);
  const focus = React.useMemo(() => (sel ? pathBox(sel.d) : null), [sel]);
  React.useEffect(() => {
    if (!sel) { setDetail(null); return; }
    let live = true;
    setDetail(null);
    fetch(`/api/suburb-guide/${sel.slug}`).then((r) => (r.ok ? r.json() : null)).then((j) => live && setDetail(j)).catch(() => {});
    return () => { live = false; };
  }, [sel]);
  // Each tapped suburb gets its own address (its guide page), so it can be shared,
  // bookmarked and reached with Back (owner, 2026-12-05). No reload: the explorer stays.
  const pick = (s: ExplorerSuburb | null) => {
    setSel(s);
    const url = s ? `/adelaide-suburbs/${s.slug}` : "/adelaide-suburbs";
    if (window.location.pathname !== url) window.history.pushState({ explorer: s?.slug ?? null }, "", url);
    if (s) document.title = `${s.name} suburb guide | Ozi Realty`;
  };
  React.useEffect(() => {
    const onPop = () => {
      const m = window.location.pathname.match(/^\/adelaide-suburbs\/([a-z0-9-]+)$/);
      setSel(m ? items.find((x) => x.slug === m[1]) ?? null : null);
    };
    // Arriving from a suburb map (?suburb=slug): open on that suburb.
    const want = new URLSearchParams(window.location.search).get("suburb");
    if (want) { const hit = items.find((x) => x.slug === want); if (hit) setSel(hit); }
    // From the homepage's "Find my suburb" (?quiz=1): open the quiz straight away.
    if (new URLSearchParams(window.location.search).get("quiz")) setMode("quiz");
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [items]);
  React.useEffect(() => setSaved(load()), []);
  const isSaved = (s: ExplorerSuburb) => saved.some((x) => x.slug === s.slug);
  const save = (s: ExplorerSuburb, on = !isSaved(s)) => {
    const next = on ? [...saved.filter((x) => x.slug !== s.slug), toSaved(s)].slice(-8) : saved.filter((x) => x.slug !== s.slug);
    setSaved(next);
    store(next);
    if (on) setBump((n) => n + 1);
  };
  const hits = q.trim().length > 1 ? items.filter((s) => s.name.toLowerCase().startsWith(q.trim().toLowerCase())).slice(0, 6) : [];
  const sc = SCALES[layer];
  // Frame the map on the suburbs with price data (the main metro area), not the outer fringe.
  const vb = React.useMemo(() => {
    const core = items.filter((s) => s.median);
    if (!core.length) return `0 0 ${w} ${h}`;
    const xs = core.map((s) => s.cx), ys = core.map((s) => s.cy);
    const pad = 40;
    const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
    const x1 = Math.min(w, Math.max(...xs) + pad), y1 = Math.min(h, Math.max(...ys) + pad);
    return `${x0} ${y0} ${x1 - x0} ${y1 - y0}`;
  }, [items, w, h]);
  const popular = ["Prospect", "Norwood", "Glenelg", "Westbourne Park", "Torrensville", "Greenacres"]
    .map((n) => items.find((s) => s.name === n))
    .filter((s): s is ExplorerSuburb => !!s);

  return (
    <div className="ex">
      <div className="ex-map">
        <ZoomSvg base={vb.split(" ").map(Number) as [number, number, number, number]} focus={focus} geo={geo} label={`Map of Adelaide suburbs coloured by ${sc.title.toLowerCase()}`} maxZoom={16}>
          {items.map((s) => (
            <path
              key={s.slug}
              d={s.d}
              fill={colour(val(s, layer), layer)}
              className={sel?.slug === s.slug ? "on" : undefined}
              onClick={() => pick(s)}
            >
              <title>{s.name}</title>
            </path>
          ))}
          {sel && <text x={sel.cx} y={sel.cy} className="ex-sel-lbl">{sel.name}</text>}
        </ZoomSvg>
        <div className="ex-top">
          <div className="ex-search">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a suburb" aria-label="Search a suburb" />
            {hits.length > 0 && (
              <ul>
                {hits.map((s) => (
                  <li key={s.slug}>
                    <button type="button" onClick={() => { pick(s); setQ(""); }}>{s.name}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="ex-layers" role="group" aria-label="Colour the map by">
            {LAYERS.map((x) => (
              <button key={x.k} type="button" aria-pressed={layer === x.k} className={layer === x.k ? "on" : ""} onClick={() => setLayer(x.k)}>{x.l}</button>
            ))}
          </div>
        </div>
        <div className="ex-legend">
          <b>{sc.title}</b>
          {sc.labels.map((l, i) => (
            <span key={l}><i style={{ background: COLOURS[sc.invert ? COLOURS.length - 1 - i : i] }} />{l}</span>
          ))}
          <span><i style={{ background: "#eeeae4" }} />no data</span>
        </div>
      </div>

      <div className="ex-panel">
        {sel ? (
          <div className="ex-card">
            <button type="button" className="ex-x" onClick={() => pick(null)} aria-label="Close">✕</button>
            <h2>{sel.name}</h2>
            <p className="ex-mut">{sel.gpoKm} km to the city</p>
            <div className="ex-kp">
              <div><span>Median house</span><b>{money(sel.median)}</b></div>
              <div><span>People</span><b>{sel.population?.toLocaleString("en-AU") ?? "—"}</b></div>
              <div><span>Train</span><b>{sel.trainKm != null ? `${sel.trainKm} km` : "—"}</b></div>
            </div>
            <div className="ex-btns">
              <button type="button" onClick={() => save(sel)}>{isSaved(sel) ? "♥ Saved" : "♡ Save"}</button>
              <button type="button" className="ex-go" onClick={() => detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>See all data ↓</button>
            </div>
          </div>
        ) : (
          <>
          <p className="ex-hint-p"><b>Tap any suburb</b> on the map to see its price, people and train, or start with a popular one:</p>
          <div className="ex-pop">{popular.map((s) => <button key={s.slug} type="button" onClick={() => pick(s)}>{s.name}</button>)}</div>
          {/* Two ways in (owner, 2026-12-06): each says what it does and what you get. */}
          <div className="ex-ways">
            <p className="ex-ways-h">Not sure where to start?</p>
            <button type="button" className="ex-way ex-way--p" onClick={() => setMode("quiz")}>
              <span className="ex-way-ic">✨</span>
              <span className="ex-way-t"><b>Find my suburb</b><span>Answer {Q.length} quick questions, get your top 3 matches</span><em>⏱ 30 seconds</em></span>
              <span className="ex-way-go">›</span>
            </button>
            {saved.length === 0 ? (
              <div className="ex-way ex-way--empty">
                <span className="ex-way-ic">♡</span>
                <span className="ex-way-t"><b>Your shortlist is empty</b><span>Tap ♡ Save on any suburb. Save 2 or more to compare them here.</span></span>
              </div>
            ) : (
              <button key={bump} type="button" className={`ex-way${bump ? " ex-way--pop" : ""}`} onClick={() => setSheet(true)}>
                <span className="ex-way-ic">♥</span>
                <span className="ex-way-t">
                  <b>My shortlist <i className="ex-way-n">{saved.length}</i></b>
                  <span>{saved.length === 1 ? "Save one more suburb to compare" : "Compare your saved suburbs side by side"}</span>
                  <em>⚖ Price · distance to city · schools</em>
                </span>
                <span className="ex-way-go">›</span>
              </button>
            )}
          </div>
          </>
        )}
        <p className="ex-src">🏛️ Valuer-General SA (Sep quarter 2026), ABS 2021 Census, SA Dept for Education, Adelaide Metro, SA Government boundaries. CC BY 4.0.</p>
      </div>

      {sel && (
        <div ref={detailRef} className="ex-detail">
          {detail ? (
            <>
              <SuburbHeader name={detail.name} postcode={detail.postcode} d={detail.data} link={`/adelaide-suburbs/${detail.slug}`} />
              <div className="wrap"><div className="sg-body"><SuburbSections name={detail.name} d={detail.data} projects={detail.projects} neighbours={detail.neighbours} /></div></div>
            </>
          ) : (
            <div className="wrap"><p className="ex-mut">Loading {sel.name}…</p></div>
          )}
        </div>
      )}
      {mode === "quiz" && <Quiz items={items} onClose={() => setMode("map")} save={save} isSaved={isSaved} onMap={(s) => { setMode("map"); pick(s); window.scrollTo({ top: 0, behavior: "smooth" }); }} />}
      {sheet && <Shortlist list={saved} setList={(l) => { setSaved(l); store(l); }} onClose={() => setSheet(false)} formKey={formKey} current="" toggleCurrent={() => {}} />}
    </div>
  );
}

const Q = [
  { k: "goal", t: "Are you buying or renting?", o: ["Buying", "Renting", "Investing"] },
  { k: "budget", t: "Your budget for a house?", o: ["Under $700k", "Under $900k", "Under $1.2M", "Under $1.5M", "No limit"] },
  { k: "need", t: "What matters most?", o: ["Near a train", "Near a primary school", "Close to the city", "A bit of everything"] },
  { k: "far", t: "How far from the city?", o: ["Up to 10 km", "Up to 20 km", "Up to 35 km", "Any distance"] },
] as const;

export type QuizSuburb = Pick<ExplorerSuburb, "slug" | "name" | "median" | "gpoKm" | "trainKm" | "primaryKm">;

/**
 * "Find my suburb". In the explorer it opens as an overlay with Save and See on map; on
 * other pages (owner, 2026-12-06) it sits inline and ends with that page's own next step.
 */
export function Quiz<S extends QuizSuburb>({ items, onClose, save, isSaved, onMap, inline, cta }: {
  items: S[];
  onClose?: () => void;
  save?: (s: S, on?: boolean) => void;
  isSaved?: (s: S) => boolean;
  onMap?: (s: S) => void;
  inline?: boolean;
  cta?: (results: S[]) => { label: string; sub: string; href: string };
}) {
  const [a, setA] = React.useState<Record<string, string>>({});
  const step = Q.findIndex((x) => !a[x.k]);
  const done = step === -1;
  const results = React.useMemo(() => {
    if (!done) return [];
    const cap = { "Under $700k": 7e5, "Under $900k": 9e5, "Under $1.2M": 1.2e6, "Under $1.5M": 1.5e6, "No limit": Infinity }[a.budget] ?? Infinity;
    const far = { "Up to 10 km": 10, "Up to 20 km": 20, "Up to 35 km": 35, "Any distance": 99 }[a.far] ?? 99;
    const score = (s: S) => {
      const t = s.trainKm ?? 9, p = s.primaryKm ?? 9;
      if (a.need === "Near a train") return t;
      if (a.need === "Near a primary school") return p;
      if (a.need === "Close to the city") return s.gpoKm;
      return t / 2 + p / 2 + s.gpoKm / 20;
    };
    return items
      .filter((s) => s.median && s.median <= cap && s.gpoKm <= far)
      .filter((s) => (a.need === "Near a train" ? (s.trainKm ?? 99) <= 2 : a.need === "Near a primary school" ? (s.primaryKm ?? 99) <= 1.5 : true))
      .sort((x, y) => score(x) - score(y))
      .slice(0, 3);
  }, [done, a, items]);
  const reason = (s: S) =>
    ["Inside your budget", `${s.gpoKm} km to the city`, s.trainKm != null ? `train ${s.trainKm} km` : null, s.primaryKm != null ? `primary ${s.primaryKm} km` : null].filter(Boolean).join(" · ");
  return (
    <div className={inline ? "ex-quiz-in" : "ex-over"} role={inline ? "region" : "dialog"} aria-modal={inline ? undefined : true} aria-label="Find my suburb">
      {!inline && (
        <div className="ex-over-h">
          <b>✨ Find my suburb</b>
          <button type="button" onClick={onClose} aria-label="Close">✕</button>
        </div>
      )}
      <div className="ex-prog"><i style={{ width: `${((done ? Q.length : step) / Q.length) * 100}%` }} /></div>
      {!done ? (
        <div className="ex-q">
          <p className="ex-step">Question {step + 1} of {Q.length}</p>
          <h3>{Q[step].t}</h3>
          {Q[step].o.map((o) => (
            <button key={o} type="button" className="ex-opt" onClick={() => setA({ ...a, [Q[step].k]: o })}>{o}</button>
          ))}
          {step > 0 && <button type="button" className="ex-back" onClick={() => { const k = Q[step - 1].k; const n = { ...a }; delete n[k]; setA(n); }}>← Back</button>}
        </div>
      ) : (
        <div className="ex-q">
          <p className="ex-step">Your matches</p>
          <h3>{results.length ? `Your top ${results.length}` : "No suburb fits all of that"}</h3>
          <p className="ex-mut">{a.goal} · {a.budget} · {a.need} · {a.far}. House medians from the Valuer-General.</p>
          {results.map((s, i) => (
            <div key={s.slug} className="ex-res">
              <span className="ex-res-rank">{i === 0 ? "Best fit" : `#${i + 1}`}</span>
              <Link href={`/adelaide-suburbs/${s.slug}`}><b>{s.name}</b></Link>
              <small>{money(s.median)} median house · {reason(s)}</small>
              {save && isSaved && onMap ? (
                <div className="ex-res-btns">
                  <button type="button" onClick={() => save(s)}>{isSaved(s) ? "♥ Saved" : "♡ Save"}</button>
                  <button type="button" className="k" onClick={() => onMap(s)}>See on map</button>
                </div>
              ) : (
                <Link href={`/adelaide-suburbs/${s.slug}`} className="ex-res-guide">Suburb guide →</Link>
              )}
            </div>
          ))}
          {results.length > 0 && (() => {
            const c = cta?.(results) ?? { label: `Talk these ${results.length} through with Esi`, sub: "Free chat · pick a time that suits you", href: "/contact/book-a-meeting" };
            return <a href={c.href} className="ex-send">{c.label}<small>{c.sub}</small></a>;
          })()}
          <button type="button" className="ex-back" onClick={() => setA({})}>Start again</button>
        </div>
      )}
    </div>
  );
}
