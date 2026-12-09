"use client";

import * as React from "react";
import Link from "next/link";

/**
 * Suburb guide bottom bar (owner, 2026-12-05, approved preview): ♥ Save, Ask Esi and one
 * main action that follows what the visitor is reading (prices → value my home, schools
 * → find me a home). Saved suburbs live in this browser only until the visitor chooses
 * to send them to Esi through the normal website form (consent recorded as for any form).
 */
export type SavedSuburb = { slug: string; name: string; median: number | null; gpoKm: number; school: string | null };
const KEY = "ozi-shortlist";
const FORM = "Suburb shortlist";
const money = (n: number | null) => (n ? `$${n.toLocaleString("en-AU")}` : "—");

export function load(): SavedSuburb[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function store(list: SavedSuburb[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
}

export function SuburbBar({ me, formKey }: { me: SavedSuburb; formKey: string | null }) {
  const [list, setList] = React.useState<SavedSuburb[]>([]);
  const [open, setOpen] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<"value" | "find">("value");
  React.useEffect(() => setList(load()), []);

  // The main button follows the section in view.
  React.useEffect(() => {
    const sch = document.getElementById("sg-schools");
    if (!sch || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setMode("find")), { rootMargin: "-30% 0px -50% 0px" });
    io.observe(sch);
    const pr = document.getElementById("sg-prices");
    const io2 = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setMode("value")), { rootMargin: "-30% 0px -50% 0px" });
    if (pr) io2.observe(pr);
    return () => {
      io.disconnect();
      io2.disconnect();
    };
  }, []);

  const saved = list.some((s) => s.slug === me.slug);
  function toggle() {
    const next = saved ? list.filter((s) => s.slug !== me.slug) : [...list, me].slice(-8);
    setList(next);
    store(next);
    setToast(saved ? `${me.name} removed` : `${me.name} saved · ${next.length} in your shortlist`);
    setTimeout(() => setToast(null), 2600);
  }

  return (
    <>
      <div className="sg-bar" role="toolbar" aria-label="Suburb actions">
        <button type="button" onClick={list.length && saved ? () => setOpen(true) : toggle} aria-pressed={saved}>
          {saved ? `♥ Saved ${list.length}` : "♡ Save"}
        </button>
        <Link href="/contact/book-a-meeting">💬 Ask Esi</Link>
        {mode === "value" ? (
          <Link className="sg-bar-main" href={`/free-property-appraisal-sa?suburb=${encodeURIComponent(me.name)}#enquire`}>
            Value my home
          </Link>
        ) : (
          <Link className="sg-bar-main" href={`/buyer-agent-adelaide?suburb=${encodeURIComponent(me.name)}#enquire`}>
            Find me a home
          </Link>
        )}
      </div>
      {toast && (
        <div className="sg-toast" role="status">
          {toast}
          {list.length > 0 && (
            <button type="button" onClick={() => { setToast(null); setOpen(true); }}>
              View
            </button>
          )}
        </div>
      )}
      {open && <Shortlist list={list} setList={(l) => { setList(l); store(l); }} onClose={() => setOpen(false)} formKey={formKey} current={me.slug} toggleCurrent={toggle} />}
    </>
  );
}

export function Shortlist({
  list,
  setList,
  onClose,
  formKey,
  current,
  toggleCurrent,
}: {
  list: SavedSuburb[];
  setList: (l: SavedSuburb[]) => void;
  onClose: () => void;
  formKey: string | null;
  current: string;
  toggleCurrent: () => void;
}) {
  const [compare, setCompare] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [v, setV] = React.useState({ firstName: "", lastName: "", email: "", phone: "", goal: "Buying", budget: "" });
  const [privacy, setPrivacy] = React.useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!formKey) return;
    if (!privacy) return setErr("Please tick the privacy box.");
    setSending(true);
    setErr(null);
    try {
      const meta = await fetch(`/api/forms/${formKey}?form=${encodeURIComponent(FORM)}`, { cache: "no-store" }).then((r) => r.json());
      const message = [
        `Suburb shortlist (${FORM})`,
        "",
        `Looking at: ${list.map((s) => s.name).join(", ")}`,
        `Goal: ${v.goal}`,
        v.budget ? `Budget: ${v.budget}` : "",
      ].filter(Boolean).join("\n");
      const r = await fetch(`/api/forms/${formKey}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: meta.token, website: "", firstName: v.firstName, lastName: v.lastName, email: v.email, phone: v.phone, message, listingRef: null, formName: meta.formName, marketingOptIn: false, consentWording: meta.consentWording }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setSent(true);
      else setErr(j.error ?? "Something went wrong. Please phone the office.");
    } catch {
      setErr("We could not send that. Please check your connection.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="sg-sheet-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sg-sheet" role="dialog" aria-modal="true" aria-label="Your suburb shortlist">
        <div className="sg-grab" />
        <div className="sg-sheet-h">
          <b>Your shortlist</b>
          <button type="button" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {sent ? (
          <p className="sg-ok">✓ Sent. Esi will be in touch about {list.map((s) => s.name).join(", ")}.</p>
        ) : (
          <>
            {list.length === 0 && <p className="sg-mut">Nothing saved yet.</p>}
            {compare && list.length > 1 ? (
              <div className="sg-cmp">
                <table>
                  <thead><tr><th /> {list.slice(0, 3).map((s) => <th key={s.slug}>{s.name}</th>)}</tr></thead>
                  <tbody>
                    <tr><td>Median house sale</td>{list.slice(0, 3).map((s) => <td key={s.slug}>{money(s.median)}</td>)}</tr>
                    <tr><td>To the city</td>{list.slice(0, 3).map((s) => <td key={s.slug}>{s.gpoKm} km</td>)}</tr>
                    <tr><td>Nearest school</td>{list.slice(0, 3).map((s) => <td key={s.slug}>{s.school ?? "—"}</td>)}</tr>
                  </tbody>
                </table>
                <button type="button" className="sg-link" onClick={() => setCompare(false)}>Back to list</button>
              </div>
            ) : (
              <ul className="sg-list">
                {list.map((s) => (
                  <li key={s.slug}>
                    <Link href={`/adelaide-suburbs/${s.slug}`}>
                      <b>{s.name}</b>
                      <small>{money(s.median)} · {s.gpoKm} km to the city</small>
                    </Link>
                    <button type="button" aria-label={`Remove ${s.name}`} onClick={() => (s.slug === current ? toggleCurrent() : setList(list.filter((x) => x.slug !== s.slug)))}>✕</button>
                  </li>
                ))}
              </ul>
            )}
            {list.length > 1 && !compare && (
              <button type="button" className="sg-link" onClick={() => setCompare(true)}>⇄ Compare {Math.min(list.length, 3)} suburbs</button>
            )}
            {list.length > 0 && formKey && (
              <form className="sg-send" onSubmit={send}>
                <p className="sg-send-h">Send my shortlist to Esi</p>
                <div className="sg-grid">
                  <input required placeholder="First name" value={v.firstName} onChange={(e) => setV({ ...v, firstName: e.target.value })} autoComplete="given-name" />
                  <input required placeholder="Last name" value={v.lastName} onChange={(e) => setV({ ...v, lastName: e.target.value })} autoComplete="family-name" />
                  <input required type="email" placeholder="Email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} autoComplete="email" />
                  <input required type="tel" placeholder="Phone" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} autoComplete="tel" />
                  <select value={v.goal} onChange={(e) => setV({ ...v, goal: e.target.value })} aria-label="I am">
                    <option>Buying</option><option>Renting</option><option>Investing</option><option>Selling</option>
                  </select>
                  <input placeholder="Budget (optional)" value={v.budget} onChange={(e) => setV({ ...v, budget: e.target.value })} />
                </div>
                <label className="sg-priv"><input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /> I agree to the <a href="/privacy" target="_blank" rel="noopener">privacy policy</a>.</label>
                {err && <p className="sg-err" role="alert">{err}</p>}
                <button className="sg-go" type="submit" disabled={sending}>{sending ? "Sending…" : "Send to Esi"}</button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
