"use client";

import * as React from "react";

export function CancelForm({ token, when, topic }: { token: string; when: string; topic: string }) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/booking/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, reason }) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setDone(true);
      else setError(j.error ?? "Something went wrong. Please phone the office.");
    } catch {
      setError("Could not reach us. Please check your connection.");
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div role="status">
        <h1>Meeting cancelled</h1>
        <p>{when} is cancelled, and you&apos;ll both get an email to confirm it.</p>
        <p><a className="btn" href="/contact/book-a-meeting">Book another time</a></p>
      </div>
    );

  return (
    <div>
      <h1>Cancel this meeting?</h1>
      <p className="bk-sum"><b>{when}</b> (Adelaide time)<br />Free consultation · {topic}</p>
      <label htmlFor="bk-reason" style={{ display: "block", fontWeight: 600, marginTop: 16 }}>Reason (optional)</label>
      <textarea id="bk-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} style={{ width: "100%", marginTop: 6 }} />
      {error && <p role="alert" style={{ color: "#b3261e" }}>{error}</p>}
      <p style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
        <button type="button" className="btn" disabled={busy} onClick={cancel} style={{ background: "#b3261e" }}>{busy ? "Cancelling…" : "Yes, cancel it"}</button>
        <a href="/contact/book-a-meeting">Pick another time instead</a>
      </p>
    </div>
  );
}
