"use client";

import * as React from "react";
import { useAction } from "@/components/forms/action-form";
import { rejectDraft } from "@/server/actions/approvals";

/**
 * Don't send, from the contact page (owner, 2026-12-03): removes this one draft from its
 * batch without opening the batch. The reason is optional for the agent; the database
 * requires one, so a plain default is filled in.
 */
export function DontSendButton({ id }: { id: string }) {
  const [open, setOpen] = React.useState(false);
  const [why, setWhy] = React.useState("");
  const a = useAction(rejectDraft);

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex rounded-xl border surface-2 font-bold px-4 min-h-10 items-center hover:surface-3">
        Don&apos;t send
      </button>
    );

  return (
    <div className="basis-full mt-2 pt-3 border-t flex flex-wrap items-center gap-2">
      <label htmlFor={`why-${id}`} className="text-[14px]">Why not? <span className="text-2">(optional, helps the next draft)</span></label>
      <input
        id={`why-${id}`}
        value={why}
        onChange={(e) => setWhy(e.target.value)}
        autoFocus
        placeholder="e.g. wrong location in the description"
        className="flex-1 min-w-[200px] rounded-lg border surface-3 px-3 min-h-10 text-[16px] sm:text-[14px] outline-none focus:border-[var(--accent)]"
      />
      <button
        type="button"
        disabled={a.pending}
        onClick={() => a.run({ id, reason: why.trim().length >= 3 ? why.trim() : "Not sent: removed from the contact page" })}
        className="rounded-xl bg-[var(--accent)] text-white font-bold px-4 min-h-10 disabled:opacity-50"
      >
        {a.pending ? "Removing…" : "Confirm"}
      </button>
      <button type="button" onClick={() => setOpen(false)} className="rounded-xl border surface-2 px-4 min-h-10">Cancel</button>
      {a.error && <p className="basis-full text-[13px] text-[#b02f2f] dark:text-[#f08a8a]">{a.error}</p>}
    </div>
  );
}
