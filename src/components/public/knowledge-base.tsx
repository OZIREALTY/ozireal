"use client";

import * as React from "react";
import { FAQS, SERVICES, TAGS, CHECKED, faqId, sourceName, type ServiceKey } from "./faq-data";

/**
 * The property knowledge base (owner, 2026-12-04, approved preview): search as you type,
 * filter by service and tag (combined, kept in the address so a view can be shared), and
 * every answer with its government source. All questions are in the server HTML, so
 * search engines read them whatever the filter.
 */
const POPULAR = ["cooling-off", "Form 1", "bond", "rent increase", "foreign buyer", "auction"];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ");

export function KnowledgeBase() {
  const [q, setQ] = React.useState("");
  const [service, setService] = React.useState<ServiceKey | "all">("all");
  const [tag, setTag] = React.useState<string>("all");
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => setPhone(window.matchMedia("(max-width: 760px)").matches), []);

  // Read ?q=, ?service=, ?tag= on arrival; write them back as they change.
  React.useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const s = p.get("service");
    if (s && SERVICES.some((x) => x.key === s)) setService(s as ServiceKey);
    const t = p.get("tag");
    if (t && TAGS.some((x) => x.key === t)) setTag(t);
    if (p.get("q")) setQ(p.get("q")!.slice(0, 80));
    if (window.location.hash) {
      const el = document.getElementById(window.location.hash.slice(1));
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        setTimeout(() => el.scrollIntoView({ block: "center" }), 50);
      }
    }
  }, []);
  React.useEffect(() => {
    const p = new URLSearchParams();
    if (service !== "all") p.set("service", service);
    if (tag !== "all") p.set("tag", tag);
    if (q.trim()) p.set("q", q.trim());
    const qs = p.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  }, [q, service, tag]);

  const words = norm(q).split(/\s+/).filter(Boolean);
  const hit = (f: (typeof FAQS)[number]) =>
    (service === "all" || f.s.includes(service)) &&
    (tag === "all" || f.t.includes(tag)) &&
    (!words.length || words.every((w) => norm(`${f.q} ${f.a} ${f.t.join(" ")}`).includes(w)));
  const shown = FAQS.filter(hit);
  const groups = SERVICES.filter((s) => service === "all" || s.key === service)
    .map((s) => ({ ...s, items: shown.filter((f) => (service === "all" ? f.s[0] === s.key : true)) }))
    .filter((g) => g.items.length);
  const tagsHere = TAGS.filter((t) => FAQS.some((f) => (service === "all" || f.s.includes(service)) && f.t.includes(t.key)));

  return (
    <>
      <div className="kb-top">
      <div className="kb-search" role="search">
        <label htmlFor="kb-q" className="sr-only">Search the questions</label>
        <input
          id="kb-q"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={phone ? 'Search, e.g. "bond"' : 'Search, e.g. "cooling-off", "bond", "Form 1"'}
          autoComplete="off"
        />
        {q && (
          <button type="button" onClick={() => setQ("")} aria-label="Clear search">
            ✕
          </button>
        )}
      </div>
      <p className="kb-popular">
        Popular:{" "}
        {POPULAR.map((p) => (
          <button key={p} type="button" onClick={() => setQ(p)}>
            {p}
          </button>
        ))}
      </p>
      </div>

      <div className="kb-layout">
        <nav className="kb-side" aria-label="Services">
          <p className="kb-side-h">By service</p>
          <button type="button" aria-pressed={service === "all"} className={service === "all" ? "on" : ""} onClick={() => setService("all")}>
            📚 All questions
          </button>
          {SERVICES.map((s) => (
            <button key={s.key} type="button" aria-pressed={service === s.key} className={service === s.key ? "on" : ""} onClick={() => { setService(s.key); setTag("all"); }}>
              {s.emoji} {s.label}
            </button>
          ))}
        </nav>

        <div className="kb-main">
          <div className="kb-tags" role="group" aria-label="Topics">
            <button type="button" aria-pressed={tag === "all"} className={tag === "all" ? "on" : ""} onClick={() => setTag("all")}>
              All topics
            </button>
            {tagsHere.map((t) => (
              <button key={t.key} type="button" aria-pressed={tag === t.key} className={tag === t.key ? "on" : ""} onClick={() => setTag(tag === t.key ? "all" : t.key)}>
                {t.emoji} {t.key}
              </button>
            ))}
          </div>
          <p className="kb-count" aria-live="polite">
            {shown.length === 0 ? "No answers match." : `${shown.length} ${shown.length === 1 ? "answer" : "answers"}`}
            {(q || service !== "all" || tag !== "all") && (
              <button type="button" onClick={() => { setQ(""); setService("all"); setTag("all"); }}>
                Clear filters
              </button>
            )}
          </p>

          {groups.map((g) => (
            <section key={g.key} aria-labelledby={`kb-${g.key}`}>
              <h2 id={`kb-${g.key}`} className="kb-h2">
                {g.emoji} {g.label}
              </h2>
              {g.items.map((f) => {
                const id = faqId(f.q);
                return (
                  <details key={id} id={id} className="kb-q" open={words.length > 0 && shown.length <= 6}>
                    <summary>
                      <h3>{f.q}</h3>
                      <span className="svc-plus" aria-hidden="true" />
                    </summary>
                    <div className="kb-a">
                      <p>{f.a}</p>
                      <p className="kb-src">
                        🏛️ Source:{" "}
                        <a href={f.u} target="_blank" rel="noopener">
                          {sourceName(f.u)}
                        </a>{" "}
                        · checked {CHECKED}
                      </p>
                      <p className="kb-meta">
                        {f.t.map((t) => (
                          <button key={t} type="button" onClick={() => setTag(t)}>
                            {TAGS.find((x) => x.key === t)?.emoji} {t}
                          </button>
                        ))}
                        <a href={`#${id}`} className="kb-link" onClick={() => navigator.clipboard?.writeText(`${window.location.origin}${window.location.pathname}#${id}`).catch(() => {})}>
                          🔗 Copy link
                        </a>
                      </p>
                    </div>
                  </details>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
