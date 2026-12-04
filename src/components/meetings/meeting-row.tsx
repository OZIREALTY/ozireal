"use client";

import * as React from "react";
import Link from "next/link";
import { useAction } from "@/components/forms/action-form";
import { addMeetingTask, cancelMeeting, setMeetingOutcome } from "@/server/actions/meetings";
import type { Meeting } from "@/server/queries/meetings";

const TZ = "Australia/Adelaide";
const hm = (d: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(d));
const OUTCOMES = [
  ["went_well", "✓ Went well"],
  ["follow_up", "Follow up"],
  ["not_a_fit", "Not a fit"],
  ["no_show", "No-show"],
] as const;
const OUTCOME_LABEL: Record<string, string> = { went_well: "Went well", follow_up: "Follow up", not_a_fit: "Not a fit", no_show: "No-show" };

export function MeetingRow({ m, mode }: { m: Meeting; mode: "upcoming" | "needs" | "past" | "cancelled" }) {
  const [cancelling, setCancelling] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [outcome, setOutcome] = React.useState<string | null>(null);
  const [note, setNote] = React.useState("");
  const cancel = useAction(cancelMeeting);
  const out = useAction(setMeetingOutcome);
  const task = useAction(addMeetingTask);
  const [tasked, setTasked] = React.useState(false);
  const name = `${m.firstName} ${m.lastName}`.trim();
  const mins = Math.round((new Date(m.endsAt).getTime() - new Date(m.startsAt).getTime()) / 60000);

  return (
    <div className="border rounded-xl px-3 py-2.5 mb-2 surface-2">
      <div className="grid grid-cols-[64px_minmax(0,1fr)_auto] gap-3 items-start">
        <div className="font-extrabold text-[15px] tabular">
          {hm(m.startsAt)}
          <span className="block font-normal text-3 text-[12px]">{mins} min</span>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {m.contactId ? (
              <Link href={`/contacts/${m.contactId}`} className="font-bold text-[var(--accent)] underline underline-offset-2">
                {name}
              </Link>
            ) : (
              <b>{name}</b>
            )}
            {m.priorBookings > 0 ? (
              <span className="rounded-full px-2 text-[12px] font-semibold bg-[#efe8fb] text-[#5b2bb5] dark:bg-[#2a1f45] dark:text-[#c3a8f5]">Booked before</span>
            ) : !m.knownBefore ? (
              <span className="rounded-full px-2 text-[12px] font-semibold bg-[#e3f4ea] text-[#1f7a4d] dark:bg-[#173527] dark:text-[#5fd39a]">New contact</span>
            ) : null}
            <span className="rounded-full px-2 text-[12px] font-semibold bg-[#e7eefc] text-[#0033cc] dark:bg-[#1a2647] dark:text-[#9db4ff]">{m.topic}</span>
            {m.outcome && <span className="rounded-full px-2 text-[12px] font-semibold surface-3">{OUTCOME_LABEL[m.outcome]}</span>}
          </div>
          <p className="text-[13.5px] mt-1">&ldquo;{m.note}&rdquo;</p>
          <p className="text-2 text-[12.5px] mt-0.5">
            {m.phone} · {m.email}
          </p>
          {m.brief && <p className="text-2 text-[12.5px] mt-0.5 line-clamp-2">✦ {m.brief}</p>}
          {mode === "cancelled" && (
            <p className="text-[12.5px] mt-1 text-[#b3261e] dark:text-[#f08a8a]">
              Cancelled by {m.cancelledBy === "agent" ? "you" : "them"}
              {m.cancelReason ? `: ${m.cancelReason}` : " (no reason given)"}
            </p>
          )}
          {m.outcomeNote && <p className="text-2 text-[12.5px] mt-0.5">Notes: {m.outcomeNote}</p>}
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {mode === "upcoming" && m.meetUrl && (
            <a href={m.meetUrl} target="_blank" rel="noopener" className="rounded-lg bg-[#1a73e8] text-white text-[12.5px] font-bold px-3 min-h-8 inline-flex items-center">
              Join Meet
            </a>
          )}
          {mode === "upcoming" && (
            <button type="button" disabled={task.pending || tasked} onClick={() => task.run({ id: m.id }).then(() => setTasked(true))} className="rounded-lg border surface-2 text-[12.5px] font-bold px-3 min-h-8 disabled:opacity-60">
              {tasked ? "✓ In tasks" : task.pending ? "Adding…" : "Add to tasks"}
            </button>
          )}
          {mode === "upcoming" && !cancelling && (
            <button type="button" onClick={() => setCancelling(true)} className="rounded-lg border surface-2 text-[12.5px] font-bold px-3 min-h-8 text-[#b3261e] dark:text-[#f08a8a]">
              Cancel
            </button>
          )}
        </div>
      </div>

      {cancelling && (
        <div className="mt-2 rounded-lg border-2 border-[#b3261e] p-2.5 bg-[#b3261e]/[0.04]">
          <label htmlFor={`cr-${m.id}`} className="font-bold text-[13.5px]">
            Cancel {m.firstName}&apos;s meeting? Reason is required
          </label>
          <textarea id={`cr-${m.id}`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} autoFocus className="mt-1.5 w-full rounded-md border surface-3 px-2.5 py-1.5 text-[16px] sm:text-[13.5px]" />
          {cancel.error && <p className="text-[12.5px] text-[#b3261e] mt-1">{cancel.error}</p>}
          <div className="flex flex-wrap items-center gap-2 mt-1.5">
            <button
              type="button"
              disabled={cancel.pending || reason.trim().length < 3}
              onClick={() => cancel.run({ id: m.id, reason })}
              className="rounded-lg bg-[#b3261e] text-white text-[13px] font-bold px-3 min-h-8 disabled:opacity-50"
            >
              {cancel.pending ? "Cancelling…" : "Confirm cancel"}
            </button>
            <button type="button" onClick={() => setCancelling(false)} className="rounded-lg border surface-2 text-[13px] px-3 min-h-8">
              Keep meeting
            </button>
            <span className="text-2 text-[12px]">{m.firstName} gets the cancellation email. The reason is saved to their history and their brief rebuilds.</span>
          </div>
        </div>
      )}

      {mode === "needs" && (
        <div className="mt-2">
          <div className="flex flex-wrap gap-1.5">
            {OUTCOMES.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setOutcome(k)} className={`rounded-full border px-2.5 py-1 text-[12.5px] ${outcome === k ? "bg-[var(--text)] text-[var(--surface)]" : "surface-2 hover:surface-3"}`}>
                {label}
              </button>
            ))}
          </div>
          {outcome && (
            <div className="mt-1.5 flex flex-wrap gap-2 items-center">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notes (optional)" className="flex-1 min-w-[180px] rounded-md border surface-3 px-2.5 min-h-8 text-[16px] sm:text-[13.5px]" />
              <button type="button" disabled={out.pending} onClick={() => out.run({ id: m.id, outcome, note })} className="rounded-lg bg-[var(--accent)] text-white text-[13px] font-bold px-3 min-h-8 disabled:opacity-50">
                {out.pending ? "Saving…" : "Save outcome"}
              </button>
              <span className="text-2 text-[12px] basis-full">Saved to their history{outcome === "follow_up" ? "; a follow-up task is added for you" : ""}. Nothing is sent to them.</span>
            </div>
          )}
          {out.error && <p className="text-[12.5px] text-[#b3261e] mt-1">{out.error}</p>}
        </div>
      )}
    </div>
  );
}
