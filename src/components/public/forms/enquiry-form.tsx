"use client";

import * as React from "react";
import type { FormDefinition, FormField } from "./definitions";
import { validateField, validateForm } from "./validate";
import { track } from "@/components/public/analytics";

/**
 * One component that renders any of the enquiry forms and posts it to the CRM.
 *
 * ## The submit path
 *
 * On mount it GETs `/api/forms/[key]?form=<formName>` for two things it cannot make up:
 * a signed token, and the exact marketing consent wording for this form. The token is
 * pinned by hash to that wording, so posting different text than was displayed is
 * rejected. That is what makes the `consents` row evidence rather than an assertion.
 *
 * Then it POSTs the envelope the route accepts, which is `.strict()`: identity, message,
 * formName and the consent fields. The service-specific answers are composed into
 * `message` as "Question: Answer" lines, which is what lands in the immutable
 * `interactions` row and what the agent reads on the contact.
 *
 * ## Consent, and where this deliberately differs from the live site
 *
 * www.ozirealty.com.au has a single required checkbox that acknowledges the privacy
 * policy, and treats submitting as the whole consent story. Under the Spam Act a
 * *marketing* consent has to be separate, specific and voluntary: bundling it into a
 * required checkbox that also does something else is precisely the pattern that makes it
 * indefensible later.
 *
 * So there are two, and they do different jobs:
 *
 *   - the required one acknowledges the privacy policy and does NOT set marketingOptIn.
 *     It is a condition of handling the enquiry, which is legitimate.
 *   - the optional one was the marketing consent. It was removed on 2026-10-29 at the
 *     owner's request, so website enquiries no longer record marketing consent and
 *     campaigns to those contacts are blocked at send time until consent is obtained.
 *
 * The adapter records a consent row only when the box was ticked AND the wording
 * travelled with it, so an unticked box is silence rather than consent. Someone can
 * always enquire without agreeing to marketing, which is the point.
 *
 * ## Failure behaviour
 *
 * If the token GET fails the form still renders, disabled, saying so and giving the
 * phone number, because a form that looks live and cannot submit is worse than one that
 * admits it. A 500 from the endpoint says the enquiry was NOT saved and to phone, rather
 * than showing a thank-you over a dropped lead.
 */

type Meta = { token: string; consentWording: string; formName: string };

export function EnquiryForm({
  definition,
  formKey,
  phone,
  phoneHref,
}: {
  definition: FormDefinition;
  formKey: string;
  phone: string;
  phoneHref: string;
}) {
  const [meta, setMeta] = React.useState<Meta | null>(null);
  const [metaFailed, setMetaFailed] = React.useState(false);
  const [values, setValues] = React.useState<Record<string, string | string[]>>({});

  // Arriving from a suburb guide (?suburb=Prospect): fill in the suburb field so the
  // visitor doesn't type it again (owner, 2026-12-05).
  React.useEffect(() => {
    const s = new URLSearchParams(window.location.search).get("suburb")?.slice(0, 60);
    if (!s) return;
    const field = definition.fields.find((f) => f.id === "suburb" || f.id === "suburbs");
    if (field) setValues((v) => (v[field.id] ? v : { ...v, [field.id]: s }));
  }, [definition.fields]);
  const [privacy, setPrivacy] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  /**
   * The New Homes project the person clicked "Talk to Esi" on, from ?project= (2026-11-04).
   * Read after mount so the statically rendered page stays the same for everyone.
   */
  const [project, setProject] = React.useState<string | null>(null);
  React.useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("project")?.trim();
    if (p) setProject(p.slice(0, 90));
  }, []);
  const [thanksOpen, setThanksOpen] = React.useState(false);
  const doneRef = React.useRef<HTMLDivElement>(null);
  const errorRef = React.useRef<HTMLParagraphElement>(null);

  /**
   * The form is long and the confirmation is short, so swapping one for the other would
   * leave the reader looking at whatever slid up underneath. The thank-you opens as a
   * dialog in the middle of the screen, and the card left in the form's place is brought
   * into view behind it, so closing the dialog does not strand anybody mid-page.
   */
  React.useEffect(() => {
    if (done) doneRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [done]);

  /** An error sits by the button, which may be below the fold on a phone. */
  React.useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);

  /** Timestamp of first render: the route enforces a minimum fill time. */
  const openedAt = React.useRef<number>(0);
  React.useEffect(() => {
    openedAt.current = Date.now();
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch(
          `/api/forms/${formKey}?form=${encodeURIComponent(definition.formName)}`,
          { cache: "no-store" },
        );
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Meta;
        if (!cancelled) setMeta(j);
      } catch {
        if (!cancelled) setMetaFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [formKey, definition.formName]);

  /** Re-check one field. Clears its message as soon as the answer becomes valid. */
  const recheck = (f: FormField, v: string | string[] | undefined) =>
    setFieldErrors((prev) => {
      const err = validateField(f, v);
      const next = { ...prev };
      if (err) next[f.id] = [err];
      else delete next[f.id];
      return next;
    });

  const TYPED = ["text", "textarea", "email", "tel"];

  const set = (f: FormField, v: string | string[]) => {
    setValues((prev) => ({ ...prev, [f.id]: v }));
    // Typing clears an error but does not raise a new one mid-word; choices re-check now.
    if (fieldErrors[f.id] || !TYPED.includes(f.kind)) recheck(f, v);
  };

  const toggle = (f: FormField, opt: string) => {
    const cur = Array.isArray(values[f.id]) ? (values[f.id] as string[]) : [];
    const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];
    setValues((prev) => ({ ...prev, [f.id]: next }));
    recheck(f, next);
  };

  /**
   * The extra answers, as readable lines. Identity fields are excluded because they
   * travel as their own envelope keys; repeating them in the body would duplicate them
   * on the interaction.
   */
  function composeMessage(): string {
    const lines: string[] = [];
    for (const f of definition.fields) {
      if (["firstName", "lastName", "email", "phone"].includes(f.id)) continue;
      const v = values[f.id];
      const text = Array.isArray(v) ? v.join(", ") : (v ?? "").toString().trim();
      if (!text) continue;
      lines.push(`${f.label}: ${text}`);
    }
    return [
      `${definition.title} (${definition.formName})`,
      ...(project ? [`Project: New homes – ${project}`] : []),
      "",
      ...lines,
    ]
      .join("\n")
      .trim();
  }


  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (!meta) return;

    const problems = validateForm(definition.fields, values);
    const ids = Object.keys(problems);
    if (ids.length) {
      setFieldErrors(problems);
      setError(
        ids.length === 1
          ? problems[ids[0]][0]
          : `Please fix the ${ids.length} highlighted fields.`,
      );
      document.getElementById(`f-${ids[0]}`)?.focus();
      return;
    }
    if (!privacy) {
      setError("Please acknowledge the privacy notice so we can handle your enquiry.");
      return;
    }

    setBusy(true);
    try {
      const r = await fetch(`/api/forms/${formKey}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          token: meta.token,
          website: "", // honeypot, left empty by a real browser
          firstName: (values.firstName ?? "") as string,
          lastName: (values.lastName ?? "") as string,
          email: (values.email ?? "") as string,
          phone: (values.phone ?? "") as string,
          message: composeMessage(),
          listingRef: project ? `New homes: ${project}`.slice(0, 120) : null,
          formName: meta.formName,
          // The marketing opt-in box was removed from the site (owner's decision,
          // 2026-10-29), so a website enquiry never records a marketing consent.
          marketingOptIn: false,
          consentWording: meta.consentWording,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setDone(true);
        setThanksOpen(true);
        // GA4 lead event: which form, page and New Homes project; nothing the person typed.
        track("generate_lead", {
          form_name: meta.formName,
          page_path: window.location.pathname,
          project: project ?? undefined,
        });
        return;
      }
      if (r.status === 422 && j.fieldErrors) setFieldErrors(j.fieldErrors);
      setError(j.error ?? "Something went wrong. Please phone the office.");
    } catch {
      setError(
        `We could not send that. Please check your connection, or phone the office on ${phone}.`,
      );
    } finally {
      setBusy(false);
    }
  }

  const firstName = ((values.firstName as string) ?? "").trim();

  if (done) {
    return (
      <>
        <div className="form-done" role="status" ref={doneRef} tabIndex={-1}>
          <strong>Thank you{firstName ? `, ${firstName}` : ""}.</strong> Your enquiry has
          reached us and we will be in touch, usually the same business day. If it is
          urgent, phone <a href={phoneHref}>{phone}</a>.
        </div>
        {thanksOpen && (
          <ThanksDialog
            firstName={firstName}
            phone={phone}
            phoneHref={phoneHref}
            onClose={() => setThanksOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <form
      className={`enq${busy ? " is-sending" : ""}`}
      onSubmit={submit}
      noValidate
      aria-busy={busy}
    >
      {busy && (
        <div className="enq-sending" role="status" aria-live="polite">
          <div className="enq-sending-in">
            <span className="enq-spinner enq-spinner--lg" aria-hidden="true" />
            <span>Sending your enquiry…</span>
          </div>
        </div>
      )}
      <h2 className="enq-title">{definition.title}</h2>
      {definition.intro && <p className="enq-intro">{definition.intro}</p>}
      {project && (
        <p className="enq-project">
          <span>About</span> New homes – {project}
        </p>
      )}

      {metaFailed && (
        <p className="enq-error" role="alert">
          This form is temporarily unavailable. Please phone{" "}
          <a href={phoneHref}>{phone}</a> and we will take your details.
        </p>
      )}

      <div className="enq-grid">
        {definition.fields.map((f) => (
          <Field
            key={f.id}
            f={f}
            value={values[f.id]}
            errors={fieldErrors[f.id]}
            onText={(v) => set(f, v)}
            onToggle={(o) => toggle(f, o)}
            onBlur={() => recheck(f, values[f.id])}
          />
        ))}
      </div>

      {/*
        The honeypot. Hidden from sight and from assistive technology, and not a
        `display:none` input a modern bot skips: it is off-screen with tabIndex -1.
      */}
      <div className="enq-hp" aria-hidden="true">
        <label htmlFor={`website-${definition.slug}`}>Leave this empty</label>
        <input id={`website-${definition.slug}`} name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="enq-consent">
        <label className="enq-check">
          <input
            type="checkbox"
            checked={privacy}
            onChange={(e) => setPrivacy(e.target.checked)}
            required
          />
          <span className="enq-mark" aria-hidden="true" />
          <span>
            I accept the Ozi Realty{" "}
            <a href="/privacy" target="_blank" rel="noopener">
              privacy policy
            </a>
            . <b>Required</b>
          </span>
        </label>
      </div>

      {error && (
        <p className="enq-error" role="alert" ref={errorRef}>
          {error}
        </p>
      )}

      <div className="enq-submit">
        <button className="btn" type="submit" disabled={busy || !meta}>
          {busy ? (
            <>
              <span className="enq-spinner" aria-hidden="true" />
              Sending…
            </>
          ) : (
            definition.submitLabel
          )}
        </button>
        {definition.quote && (
          <figure className="enq-quote">
            <blockquote>“{definition.quote.text}”</blockquote>
            <figcaption><b>Esi Dor</b> · author, <i>{definition.quote.by}</i></figcaption>
          </figure>
        )}
        {!definition.quote && (
        <p className="enq-reassure">
          No obligation. We usually reply the same business day, and you can always phone{" "}
          <a href={phoneHref}>{phone}</a>.
        </p>
        )}
      </div>
    </form>
  );
}

/**
 * The confirmation, in the middle of the screen where the eye already is. A modal dialog:
 * focus moves to its button, Escape and the backdrop close it, and the page behind does
 * not scroll while it is open.
 */
function ThanksDialog({
  firstName,
  phone,
  phoneHref,
  onClose,
}: {
  firstName: string;
  phone: string;
  phoneHref: string;
  onClose: () => void;
}) {
  const closeRef = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="thanks-backdrop" onClick={onClose}>
      <div
        className="thanks"
        role="dialog"
        aria-modal="true"
        aria-labelledby="thanks-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="thanks-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>
        <h2 id="thanks-title" className="thanks-title">
          Thank you{firstName ? `, ${firstName}` : ""}
        </h2>
        <p className="thanks-lede">Your enquiry has reached our team.</p>
        <ul className="thanks-next">
          <li>We usually reply the same business day.</li>
          <li>
            If it is urgent, phone <a href={phoneHref}>{phone}</a>.
          </li>
        </ul>
        <button ref={closeRef} type="button" className="btn thanks-close" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function Field({
  f,
  value,
  errors,
  onText,
  onToggle,
  onBlur,
}: {
  f: FormField;
  value: string | string[] | undefined;
  errors?: string[];
  onText: (v: string) => void;
  onToggle: (o: string) => void;
  onBlur: () => void;
}) {
  const id = `f-${f.id}`;
  const errId = `${id}-err`;
  const bad = !!errors?.length;
  const cls = `enq-field${f.half ? " enq-field--half" : ""}${bad ? " is-invalid" : ""}`;
  const errorLine = bad ? (
    <p className="enq-field-error" id={errId} role="alert">
      {errors![0]}
    </p>
  ) : null;
  const aria = {
    "aria-invalid": bad || undefined,
    "aria-describedby": bad ? errId : undefined,
  };

  if (f.kind === "radio" || f.kind === "checkbox") {
    const selected = Array.isArray(value) ? value : value ? [value as string] : [];
    /*
      Two layouts, chosen by content. A set of short answers (Yes / No, 6 months /
      12 months) reads best as small chips sitting together; a set of long ones
      ("Established mid-range areas ($700k – $900k)") has to be a grid, or flex shrinks
      them to different widths and wraps the text to three ragged lines.
    */
    const longest = Math.max(...(f.options ?? [""]).map((o) => o.length));
    const compact = longest <= 16;
    return (
      <fieldset className={`${cls} enq-field--group`} {...aria}>
        <legend>
          {f.label}
          {f.required && <span className="enq-req" aria-hidden="true">*</span>}
        </legend>
        <div className={`enq-options${compact ? " enq-options--compact" : ""}`}>
          {f.options?.map((o, i) => (
            <label className="enq-opt" key={o}>
              <input
                id={i === 0 ? id : undefined}
                type={f.kind}
                name={f.id}
                value={o}
                checked={selected.includes(o)}
                onChange={() => (f.kind === "radio" ? onText(o) : onToggle(o))}
              />
              <span className="enq-mark" aria-hidden="true" />
              <span className="enq-opt-label">{o}</span>
            </label>
          ))}
        </div>
        {errorLine}
      </fieldset>
    );
  }

  if (f.kind === "select") {
    return (
      <div className={cls}>
        <label htmlFor={id}>
          {f.label}
          {f.required && <span className="enq-req" aria-hidden="true">*</span>}
        </label>
        <select
          id={id}
          name={f.id}
          value={(value as string) ?? ""}
          onChange={(e) => onText(e.target.value)}
          onBlur={onBlur}
          {...aria}
        >
          <option value="" disabled>
            Select an option
          </option>
          {f.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        {errorLine}
      </div>
    );
  }

  return (
    <div className={cls}>
      <label htmlFor={id}>
        {f.label}
        {f.required && <span className="enq-req" aria-hidden="true">*</span>}
      </label>
      {f.kind === "textarea" ? (
        <textarea
          id={id}
          name={f.id}
          rows={3}
          maxLength={2000}
          placeholder={f.placeholder}
          value={(value as string) ?? ""}
          onChange={(e) => onText(e.target.value)}
          onBlur={onBlur}
          {...aria}
        />
      ) : (
        <input
          id={id}
          name={f.id}
          type={f.kind}
          placeholder={
            f.placeholder ??
            (f.kind === "email" ? "name@example.com" : f.kind === "tel" ? "0412 345 678" : undefined)
          }
          inputMode={f.kind === "tel" ? "tel" : f.id === "postcode" ? "numeric" : undefined}
          maxLength={
            f.kind === "date"
              ? undefined
              : f.kind === "email"
                ? 254
                : f.kind === "tel"
                  ? 20
                  : f.id === "postcode"
                    ? 4
                    : 200
          }
          min={f.kind === "date" ? new Date().toISOString().slice(0, 10) : undefined}
          autoComplete={
            f.id === "firstName"
              ? "given-name"
              : f.id === "lastName"
                ? "family-name"
                : f.id === "email"
                  ? "email"
                  : f.id === "phone"
                    ? "tel"
                    : f.id === "postcode"
                      ? "postal-code"
                      : "off"
          }
          value={(value as string) ?? ""}
          onChange={(e) => onText(e.target.value)}
          onBlur={onBlur}
          {...aria}
        />
      )}
      {errorLine}
    </div>
  );
}
