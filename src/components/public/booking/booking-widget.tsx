"use client";

import * as React from "react";

/**
 * Book a free meeting (owner, 2026-12-04, approved preview): pick a topic and a free time
 * from Esi's Google Calendar, give your details, get a confirmation with a Google Meet
 * link. Falls back to the request form when the calendar is not connected.
 */
const DEFAULT_TOPICS = ["Selling my home", "Renting out my property", "Buying", "Investing", "Property management", "Something else"];
const FORM = "Free meeting booking";
const TZ = "Australia/Adelaide";

type Day = { date: string; slots: string[] };
type Meta = { token: string; consentWording: string; formName: string };

const time = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", ...opts }).format(new Date(`${date}T00:00:00Z`));

export function BookingWidget({ formKey, fallback }: { formKey: string; fallback: React.ReactNode }) {
  const [days, setDays] = React.useState<Day[] | null>(null);
  const [topics, setTopics] = React.useState<string[]>(DEFAULT_TOPICS);
  const [minutes, setMinutes] = React.useState(30);
  const [connected, setConnected] = React.useState(true);
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [step, setStep] = React.useState<1 | 2 | 3>(1);
  const [topic, setTopic] = React.useState("");
  const [day, setDay] = React.useState<string | null>(null);
  const [slot, setSlot] = React.useState<string | null>(null);
  const [v, setV] = React.useState({ firstName: "", lastName: "", email: "", phone: "", note: "" });
  const [privacy, setPrivacy] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [result, setResult] = React.useState<{ when: string; meetUrl: string | null } | null>(null);

  const loadSlots = React.useCallback(async () => {
    try {
      const r = await fetch(`/api/booking/${formKey}/slots`, { cache: "no-store" });
      const j = (await r.json()) as { connected?: boolean; days?: Day[]; topics?: string[]; minutes?: number };
      if (j.topics?.length) setTopics(j.topics);
      if (j.minutes) setMinutes(j.minutes);
      setConnected(j.connected !== false);
      setDays(j.days ?? []);
      // Arriving from "Next free times" (?slot=ISO): open on that day with the time chosen.
      const want = new URLSearchParams(window.location.search).get("slot");
      const hitDay = want ? j.days?.find((d) => d.slots.includes(want)) : undefined;
      if (hitDay && want) {
        setDay(hitDay.date);
        setSlot(want);
      } else setDay((d) => d ?? j.days?.[0]?.date ?? null);
    } catch {
      setDays([]);
    }
  }, [formKey]);

  React.useEffect(() => {
    loadSlots();
    fetch(`/api/forms/${formKey}?form=${encodeURIComponent(FORM)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: Meta) => setMeta(j))
      .catch(() => null);
  }, [formKey, loadSlots]);

  // A new step starts at its top, not wherever the last tap left the page (phones).
  const firstStep = React.useRef(true);
  React.useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    const el = document.getElementById("meeting");
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 90, behavior: "smooth" });
  }, [step]);

  if (!connected) return <>{fallback}</>;

  const current = days?.find((d) => d.date === day);

  async function book(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (!meta || !slot) return;
    if (!privacy) {
      setError("Please acknowledge the privacy notice so we can book your meeting.");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/booking/${formKey}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: meta.token, website: "", start: slot, topic, ...v, consentWording: meta.consentWording }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setResult({ when: j.when ?? "", meetUrl: j.meetUrl ?? null });
        setStep(3);
        return;
      }
      if (j.fieldErrors) setFieldErrors(j.fieldErrors);
      if (j.taken) {
        setSlot(null);
        setStep(1);
        loadSlots();
      }
      setError(j.error ?? "Something went wrong. Please phone the office.");
    } catch {
      setError("We could not reach the server. Please check your connection.");
    } finally {
      setBusy(false);
    }
  }

  function next() {
    if (!topic) {
      setError("Choose what you would like to discuss first.");
      document.getElementById("bk-topic")?.focus();
      return;
    }
    setError(null);
    setStep(2);
  }

  if (step === 3 && result)
    return (
      <div className="bk-done" role="status">
        <div className="bk-tick" aria-hidden="true">✓</div>
        <h2 className="enq-title">You&apos;re booked in</h2>
        <p className="bk-when">{result.when}</p>
        <p>(Adelaide time) with Esi Dor, on Google Meet.</p>
        <p>We&apos;ve emailed you the details, the Meet link, and a link to cancel if plans change.</p>
        {result.meetUrl && (
          <p>
            <a className="btn" href={result.meetUrl} target="_blank" rel="noopener">Join link (Google Meet)</a>
          </p>
        )}
      </div>
    );

  if (step === 2 && slot)
    return (
      <form onSubmit={book} noValidate>
        <h2 className="enq-title">Your details</h2>
        <p className="bk-sum">
          <b>{dayLabel(day!, { weekday: "long", day: "numeric", month: "long" })}, {time(slot)}</b> (Adelaide time)
          <br />
          {topic} · {minutes} minutes · Google Meet
          <br />
          <button type="button" className="bk-link" onClick={() => setStep(1)}>Change time</button>
        </p>
        <div className="enq-grid">
          {(
            [
              ["firstName", "First name", "text", "given-name"],
              ["lastName", "Last name", "text", "family-name"],
              ["email", "Email", "email", "email"],
              ["phone", "Phone", "tel", "tel"],
            ] as const
          ).map(([k, label, type, ac]) => (
            <div className="enq-field enq-field--half" key={k}>
              <label htmlFor={`bk-${k}`}>
                {label} <span className="enq-req" aria-hidden="true">*</span>
              </label>
              <input id={`bk-${k}`} type={type} autoComplete={ac} required value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
              {fieldErrors[k]?.[0] && <p className="enq-field-error">{fieldErrors[k][0]}</p>}
            </div>
          ))}
          <div className="enq-field">
            <label htmlFor="bk-note">
              Anything we should know? <span className="enq-req" aria-hidden="true">*</span>
            </label>
            <textarea id="bk-note" required rows={4} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="e.g. 3-bed in Prospect, thinking of listing in February" />
            {fieldErrors.note?.[0] && <p className="enq-field-error">{fieldErrors.note[0]}</p>}
          </div>
        </div>
        <div className="enq-hp" aria-hidden="true">
          <label htmlFor="bk-website">Leave this empty</label>
          <input id="bk-website" name="website" tabIndex={-1} autoComplete="off" />
        </div>
        <div className="enq-consent bk-consent">
          <label className="enq-check">
            <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} required />
            <span className="enq-mark" aria-hidden="true" />
            <span>
              I agree to the <a href="/privacy" target="_blank" rel="noopener">privacy policy</a>.
            </span>
          </label>
        </div>
        {error && <p className="enq-error" role="alert">{error}</p>}
        <div className="enq-submit">
          <button className="btn" type="submit" disabled={busy || !meta || !v.firstName || !v.lastName || !v.email || !v.phone || v.note.trim().length < 3}>
            {busy ? "Booking…" : "Confirm booking"}
          </button>
        </div>
      </form>
    );

  return (
    <div>
      <h2 className="enq-title">Book your free consultation</h2>
      <p className="enq-intro">{minutes} minutes on Google Meet with Esi. Pick a time that suits you.</p>
      {error && <p className="enq-error" role="alert">{error}</p>}
      <div className="enq-field">
        <label htmlFor="bk-topic">
          What would you like to discuss? <span className="enq-req" aria-hidden="true">*</span>
        </label>
        <select id="bk-topic" className="bk-select" value={topic} onChange={(e) => setTopic(e.target.value)}>
          <option value="">Select an option</option>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>

      {days === null ? (
        <p className="bk-muted">Loading free times…</p>
      ) : days.length === 0 ? (
        <p className="bk-muted">No free times in the next month. Please send a message instead, or phone 1800 400 333.</p>
      ) : (
        <div className="bk-pick">
          <MonthCalendar days={days} selected={day} onPick={(d) => { setDay(d); setSlot(null); }} />
          {current && (
            <div className="bk-times">
              <p className="bk-label">{dayLabel(current.date, { weekday: "long", day: "numeric", month: "long" })}</p>
              <div className="bk-slots">
                {current.slots.map((s) =>
                  s === slot ? (
                    <div key={s} className="bk-split">
                      <span>{time(s)}</span>
                      <button type="button" onClick={next}>Next →</button>
                    </div>
                  ) : (
                    <button key={s} type="button" className="bk-slot" onClick={() => setSlot(s)}>
                      {time(s)}
                    </button>
                  ),
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="enq-submit bk-next-m">
        <button className="btn" type="button" disabled={!slot} onClick={next}>
          Next: your details
        </button>
      </div>
      <p className="enq-reassure">Only times free in Esi&apos;s diary are shown. You&apos;ll get a Google Meet link by email.</p>
    </div>
  );
}

/** Month view, Monday first: free days blue, chosen day solid, today dotted. */
function MonthCalendar({ days, selected, onPick }: { days: Day[]; selected: string | null; onPick: (d: string) => void }) {
  const free = new Set(days.map((d) => d.date));
  const first = days[0].date.slice(0, 7);
  const last = days[days.length - 1].date.slice(0, 7);
  const [month, setMonth] = React.useState((selected ?? days[0].date).slice(0, 7));
  const [y, m] = month.split("-").map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`)];
  return (
    <div className="bk-cal">
      <div className="bk-cal-head">
        <b>{new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(y, m - 1, 1)))}</b>
        <span>
          <button type="button" aria-label="Previous month" disabled={month <= first} onClick={() => shift(-1)}>‹</button>
          <button type="button" aria-label="Next month" disabled={month >= last} onClick={() => shift(1)}>›</button>
        </span>
      </div>
      <div className="bk-grid" role="grid" aria-label="Choose a day">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((w) => (
          <i key={w}>{w}</i>
        ))}
        {cells.map((c, i) =>
          c ? (
            <button
              key={c}
              type="button"
              disabled={!free.has(c)}
              aria-pressed={c === selected}
              aria-label={dayLabel(c, { weekday: "long", day: "numeric", month: "long" })}
              className={`${free.has(c) ? "free" : ""}${c === selected ? " on" : ""}${c === today ? " today" : ""}`}
              onClick={() => onPick(c)}
            >
              {Number(c.slice(8))}
            </button>
          ) : (
            <span key={`e${i}`} />
          ),
        )}
      </div>
      <p className="bk-tz">Adelaide time</p>
    </div>
  );
}
