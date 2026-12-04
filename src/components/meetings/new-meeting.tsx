"use client";

import * as React from "react";
import { CalendarPlus } from "lucide-react";
import { useAction, Modal, Input, SubmitButton, CancelButton, FormError } from "@/components/forms/action-form";
import { SearchSelect } from "@/components/forms/search-select";
import { createAgentMeeting } from "@/server/actions/meetings";

/**
 * New meeting (owner, 2026-12-05): pick a contact and any date, time and length. The
 * contact is emailed the Google Meet link with a cancel link; it lands in Google
 * Calendar and in the contact's history.
 */
/** Every service the agency offers (owner, 2026-12-05), plus the website form topics. */
const SERVICES = [
  "Free property appraisal",
  "Selling my home",
  "Buyer's agent",
  "Buying",
  "Property management",
  "Renting out my property",
  "Rental appraisal / rental report",
  "Renting a property",
  "Property investment",
  "Overseas investment",
  "New homes and house & land",
  "Land opportunities",
  "Property strategy",
  "Suburb insight report",
  "Selling a business",
  "Something else",
];

export function NewMeetingButton({ contacts, topics }: { contacts: { value: string; label: string; hint?: string | null }[]; topics: string[] }) {
  const [open, setOpen] = React.useState(false);
  const [sent, setSent] = React.useState<string | null>(null);
  const a = useAction(createAgentMeeting, {
    onSuccess: (r) => {
      setOpen(false);
      setSent((r as { when: string }).when);
    },
  });
  const options = [...new Set([...SERVICES, ...topics])];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Adelaide" }).format(new Date());

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    a.run({
      contactId: f.get("contactId"),
      date: f.get("date"),
      time: f.get("time"),
      minutes: f.get("minutes"),
      topic: f.get("topic"),
      note: f.get("note") ?? "",
    });
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        {sent && <span className="text-[13px] text-[#1f7a4d] dark:text-[#5fd39a]">✓ Booked for {sent}. The Meet link was emailed.</span>}
        <button
          type="button"
          onClick={() => {
            a.reset();
            setOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] text-white text-[13px] font-semibold px-3 min-h-9 hover:opacity-90"
        >
          <CalendarPlus size={14} /> New meeting
        </button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New meeting with a contact">
        <form onSubmit={submit} className="space-y-3">
          <SearchSelect label="Contact" name="contactId" options={contacts.map((c) => ({ ...c, hint: c.hint ?? undefined }))} errors={a.fieldErrors.contactId} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Date" name="date" type="date" min={today} defaultValue={today} errors={a.fieldErrors.date} />
            <Input label="Time (Adelaide)" name="time" type="time" step={300} defaultValue="10:00" errors={a.fieldErrors.time} />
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
              <select name="topic" defaultValue={SERVICES[0]} className="mt-1 w-full rounded-md border surface-2 px-2.5 min-h-9 text-[16px] sm:text-[13.5px]">
                {options.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-[13px] font-medium">
            Note for the email (optional)
            <textarea name="note" rows={3} className="mt-1 w-full rounded-md border surface-2 px-2.5 py-1.5 text-[16px] sm:text-[13.5px]" placeholder="e.g. We'll go through the appraisal together." />
          </label>
          <p className="text-2 text-[12.5px]">They get an email with the time, the Google Meet link and a cancel link. It goes into your Google Calendar and their history.</p>
          <FormError message={a.error} />
          <div className="flex gap-2">
            <SubmitButton pending={a.pending}>Book and send the invite</SubmitButton>
            <CancelButton onClick={() => setOpen(false)} />
          </div>
        </form>
      </Modal>
    </>
  );
}
