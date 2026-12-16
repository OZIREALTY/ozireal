"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { cancelCampaignDrafts, restoreCampaignDrafts } from "@/server/actions/campaigns";

/**
 * "Cancel these emails" (owner, 2026-12-16): asks once, discards every waiting draft of
 * the campaign and stops it. Returns an undo the caller can offer.
 */
type Done = { cancelled: number; at: string; previousStatus: string };

export async function cancelEmails(campaignId: string): Promise<{ msg: string; undo?: () => Promise<void> }> {
  const r = (await cancelCampaignDrafts({ campaignId }).catch(() => undefined)) as { ok: boolean; error?: string; data?: Done } | undefined;
  if (!r?.ok) return { msg: r?.error ?? "Could not reach the server." };
  const d = r.data as Done;
  return {
    msg: `${d.cancelled} email${d.cancelled === 1 ? "" : "s"} cancelled. Nothing was sent.`,
    undo: async () => {
      await restoreCampaignDrafts({ campaignId, at: d.at, previousStatus: d.previousStatus }).catch(() => null);
    },
  };
}

export function CancelEmailsButton({ campaignId, count }: { campaignId: string; count: number }) {
  const router = useRouter();
  const [ask, setAsk] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{ msg: string; undo?: () => Promise<void> } | null>(null);
  if (note)
    return (
      <span className="inline-flex items-center gap-2 text-[13.5px]">
        {note.msg}
        {note.undo && (
          <button type="button" className="font-bold text-[var(--accent)] hover:underline" onClick={async () => { await note.undo!(); setNote(null); router.refresh(); }}>
            Undo
          </button>
        )}
      </span>
    );
  if (count === 0) return null;
  return ask ? (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => { setBusy(true); const n = await cancelEmails(campaignId); setBusy(false); setAsk(false); setNote(n); router.refresh(); }}
        className="rounded-xl bg-[#b02f2f] text-white font-bold px-4 min-h-10 disabled:opacity-60"
      >
        {busy ? "Cancelling…" : `Yes, cancel ${count}`}
      </button>
      <button type="button" className="rounded-xl border px-3 min-h-10" onClick={() => setAsk(false)}>Keep</button>
    </span>
  ) : (
    <button type="button" onClick={() => setAsk(true)} className="rounded-xl border border-[#b02f2f]/40 text-[#b02f2f] font-bold px-4 min-h-10">
      Cancel these emails
    </button>
  );
}
