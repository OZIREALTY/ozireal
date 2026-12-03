"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { useAction } from "@/components/forms/action-form";
import { logInteraction } from "@/server/actions/contacts";

/**
 * Edit the rolling brief (owner, 2026-12-03). The brief stays derived (§4): what the
 * agent types is saved as a correction note in the contact's history, which the rebuild
 * job reads, so the change survives every later rebuild instead of being overwritten.
 */
const STARTERS = ["Budget changed: ", "Timeline changed: ", "Found a place. ", "Not interested any more. "];

export function BriefEdit({ contactId }: { contactId: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const [saved, setSaved] = React.useState(false);
  const a = useAction(logInteraction, {
    onSuccess: () => {
      setOpen(false);
      setText("");
      setSaved(true);
      // The rebuild runs in the background; pick up the new brief when it lands.
      for (const ms of [6000, 15000, 30000]) setTimeout(() => router.refresh(), ms);
      setTimeout(() => setSaved(false), 30000);
    },
  });

  return (
    <>
      <button
        type="button"
        onClick={() => {
          a.reset();
          setOpen((o) => !o);
        }}
        className="inline-flex items-center gap-1 rounded-md border surface-2 text-[12.5px] font-semibold px-2.5 min-h-7 hover:surface-3"
      >
        <Pencil size={12} /> Edit
      </button>
      {saved && <span className="text-[12px] text-[#006300] dark:text-[#5fc45f]">Saved. Rebuilding…</span>}
      {open && (
        <div className="basis-full mt-2 rounded-xl border-2 border-[var(--accent)] p-3 surface-2">
          <label htmlFor="brief-fix" className="font-semibold text-[13.5px]">What&apos;s wrong or what&apos;s new?</label>
          <textarea
            id="brief-fix"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            autoFocus
            placeholder="e.g. Spoke by phone today. Flexible on move-in until mid-January."
            className="mt-1.5 w-full rounded-lg border surface-3 px-3 py-2 text-[16px] sm:text-[13.5px] outline-none focus:border-[var(--accent)]"
          />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {STARTERS.map((s) => (
              <button key={s} type="button" onClick={() => setText((t) => (t ? `${t.trimEnd()} ${s}` : s))} className="rounded-full border px-2.5 py-1 text-[12px] text-2 hover:surface-3">
                + {s.replace(/[:.]\s*$/, "")}
              </button>
            ))}
          </div>
          {a.error && <p className="mt-2 text-[12.5px] text-[#b02f2f] dark:text-[#f08a8a]">{a.error}</p>}
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              disabled={a.pending || !text.trim()}
              onClick={() =>
                a.run({ contactId, channel: "manual", direction: "out", subject: "Correction to the brief (from the agent)", body: text.trim() })
              }
              className="rounded-md bg-[var(--accent)] text-white text-[13px] font-semibold px-3.5 min-h-8 disabled:opacity-50"
            >
              {a.pending ? "Saving…" : "Save and rebuild"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border surface-2 text-[13px] px-3.5 min-h-8">
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
