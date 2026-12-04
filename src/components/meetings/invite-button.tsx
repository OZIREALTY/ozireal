"use client";

import * as React from "react";
import { Video } from "lucide-react";
import { useAction, Modal, Input, SubmitButton, CancelButton, FormError } from "@/components/forms/action-form";
import { createAgentMeeting, nextFreeTimes } from "@/server/actions/meetings";
import { SERVICES } from "./services";

/**
 * Invite to meeting from a contact's page (owner, 2026-12-05, approved preview). Same
 * path as New meeting on the Meetings page: Google event with a Meet link, the designed
 * email to the contact, their history, and the Meetings list.
 */
const TZ = "Australia/Adelaide";
const ROLE_TOPIC: Record<string, string> = {
  buyer: "Buyer's agent",
  vendor: "Selling my home",
  landlord: "Property management",
  tenant: "Renting a property",
  investor: "Property investment",
  developer: "Land opportunities",
  business_vendor: "Selling a business",
};
const dateOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));
const timeOf = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const chip = (iso: string) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, weekday: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

export function InviteMeetingButton({
  contactId,
  name,
  email,
  roles,
  blocked,
}: {
  contactId: string;
  name: string;
  email: string | null;
  roles: string[];
  /** Why it can't be used (no email, do not contact), or null. */
  blocked: string | null;
}) {
  const [open, setOpen] = React.useState(false);
  const [date, setDate] = React.useState("");
  const [time, setTime] = React.useState("10:00");
  const [picks, setPicks] = React.useState<string[] | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const a = useAction(createAgentMeeting, {
    onSuccess: (r) => {
      setOpen(false);
      setDone((r as { when: string }).when);
      setTimeout(() => setDone(null), 9000);
    },
  });
  const free = useAction(nextFreeTimes, { refreshOnSuccess: false, onSuccess: (r) => setPicks((r as { slots: string[] }).slots) });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
  const topic = roles.map((r) => ROLE_TOPIC[r]).find(Boolean) ?? SERVICES[0];

  function openBox() {
    a.reset();
    setDate(today);
    setPicks(null);
    free.run({});
    setOpen(true);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    a.run({ contactId, date, time, minutes: f.get("minutes"), topic: f.get("topic"), note: f.get("note") ?? "" });
  }

  return (
    <>
      <button
        type="button"
        disabled={!!blocked}
        title={blocked ?? undefined}
        onClick={openBox}
        className="inline-flex items-center gap-1.5 rounded-md bg-[#1a73e8] text-white text-[13px] font-semibold px-3 min-h-9 hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <Video size={14} /> Invite to meeting
      </button>
      {blocked && <span className="sr-only">{blocked}</span>}
      {done && (
        <div role="status" className="fixed z-[80] bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 w-[min(92vw,480px)] rounded-xl bg-[#1f6b45] text-white text-[13.5px] px-4 py-3 shadow-xl flex items-start gap-3">
          <span className="flex-1">✓ Meeting booked for {done}. The Google Meet link was emailed to {name.split(" ")[0]}.</span>
          <button type="button" aria-label="Close" onClick={() => setDone(null)} className="opacity-80 hover:opacity-100">✕</button>
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Invite to a meeting">
        <form onSubmit={submit} className="space-y-3">
          <p className="text-2 text-[13px] -mt-1">They get an email with the time and a Google Meet link.</p>
          <div className="flex items-center gap-2.5 rounded-lg surface-2 px-3 py-2">
            <span className="h-8 w-8 rounded-full bg-[var(--text)] text-[var(--surface)] grid place-items-center text-[12px] font-bold">
              {name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("")}
            </span>
            <div className="min-w-0">
              <b className="block text-[14px]">{name}</b>
              <span className="text-2 text-[12px] truncate block">{email}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Date" name="date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} errors={a.fieldErrors.date} />
            <Input label="Time (Adelaide)" name="time" type="time" step={300} value={time} onChange={(e) => setTime(e.target.value)} errors={a.fieldErrors.time} />
          </div>
          <div>
            <p className="text-[12.5px] font-medium mb-1.5">Quick pick from your free times</p>
            {picks === null ? (
              <p className="text-2 text-[12.5px]">Checking your calendar…</p>
            ) : picks.length === 0 ? (
              <p className="text-2 text-[12.5px]">No free times found. Type any date and time above.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {picks.map((p) => {
                  const on = dateOf(p) === date && timeOf(p) === time;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setDate(dateOf(p));
                        setTime(timeOf(p));
                      }}
                      className={`rounded-full border px-2.5 py-1 text-[12.5px] font-semibold ${on ? "bg-[#1a73e8] text-white border-[#1a73e8]" : "border-[#c7d3f5] text-[#0033cc] dark:text-[#9db4ff]"}`}
                    >
                      {chip(p)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[13px] font-medium">
              Length
              <select name="minutes" defaultValue="30" className="mt-1 w-full rounded-md border surface-2 px-2.5 min-h-9 text-[16px] sm:text-[13.5px]">
                <option value="15">15 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">1 hour</option>
                <option value="90">1.5 hours</option>
                <option value="120">2 hours</option>
              </select>
            </label>
            <label className="block text-[13px] font-medium">
              Topic
              <select name="topic" defaultValue={topic} className="mt-1 w-full rounded-md border surface-2 px-2.5 min-h-9 text-[16px] sm:text-[13.5px]">
                {SERVICES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-[13px] font-medium">
            Note for the email (optional)
            <textarea name="note" rows={3} className="mt-1 w-full rounded-md border surface-2 px-2.5 py-1.5 text-[16px] sm:text-[13.5px]" />
          </label>
          <p className="text-2 text-[12px]">Goes into your Google Calendar and {name.split(" ")[0]}&apos;s history, and shows on the Meetings page. They can cancel from the email.</p>
          <FormError message={a.error} />
          <div className="flex gap-2">
            <SubmitButton pending={a.pending}>Send invite with Meet link</SubmitButton>
            <CancelButton onClick={() => setOpen(false)} />
          </div>
        </form>
      </Modal>
    </>
  );
}
