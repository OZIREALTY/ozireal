"use client";

import * as React from "react";

/**
 * The next three free consultation times (owner, 2026-12-05), live from the booking
 * calendar. Each opens the booking on the Contact page with that time already chosen.
 * Renders nothing when the calendar isn't connected or has no free times.
 */
const TZ = "Australia/Adelaide";
const day = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, weekday: "short", day: "numeric" }).format(new Date(iso));
const time = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

export function NextTimes({ formKey }: { formKey: string }) {
  const [slots, setSlots] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    fetch(`/api/booking/${formKey}/slots`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { days?: { slots: string[] }[] }) => {
        const out: string[] = [];
        for (const d of j.days ?? []) {
          out.push(...d.slots.slice(0, 2));
          if (out.length >= 3) break;
        }
        setSlots(out.slice(0, 3));
      })
      .catch(() => setSlots([]));
  }, [formKey]);

  if (slots === null) return <div className="ctx-slots ctx-slots--loading" aria-hidden="true"><span /><span /><span /></div>;
  if (!slots.length) return null;
  return (
    <>
      <p className="ctx-h">Next free times</p>
      <div className="ctx-slots">
        {slots.map((s) => (
          <a key={s} href={`/contact/book-a-meeting?slot=${encodeURIComponent(s)}`}>
            {day(s)}
            <small>{time(s)}</small>
          </a>
        ))}
      </div>
    </>
  );
}
