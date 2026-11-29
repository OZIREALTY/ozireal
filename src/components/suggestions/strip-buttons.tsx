"use client";

import { useAction, FormError } from "@/components/forms/action-form";
import { commitConfirmItem, discardConfirmItem, resolveMergeReview } from "@/server/actions/contacts";

const ok = "rounded-[7px] bg-[#2E7D32] text-white px-2.5 min-h-8 text-[12.5px] font-semibold hover:opacity-90 disabled:opacity-60";
const no = "rounded-[7px] border surface-2 px-2.5 min-h-8 text-[12.5px] font-semibold text-2 hover:surface-3 disabled:opacity-60";

export function StripButtons({ id, okLabel }: { id: string; okLabel: string }) {
  const commit = useAction(commitConfirmItem);
  const discard = useAction(discardConfirmItem);
  const busy = commit.pending || discard.pending;
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button type="button" disabled={busy} onClick={() => commit.run({ id })} className={ok}>
        {commit.pending ? "Saving…" : okLabel}
      </button>
      <button type="button" disabled={busy} onClick={() => discard.run({ id })} className={no}>
        {discard.pending ? "…" : "Reject"}
      </button>
      {(commit.error || discard.error) && <FormError message={commit.error ?? discard.error} />}
    </div>
  );
}

export function StripMergeButtons({ id }: { id: string }) {
  const a = useAction(resolveMergeReview);
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button type="button" disabled={a.pending} onClick={() => a.run({ id, decision: "merged" })} className={ok}>
        {a.pending ? "Working…" : "Merge"}
      </button>
      <button type="button" disabled={a.pending} onClick={() => a.run({ id, decision: "kept_both" })} className={no}>
        Not the same
      </button>
      {a.error && <FormError message={a.error} />}
    </div>
  );
}
