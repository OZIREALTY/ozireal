"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil, Sparkles } from "lucide-react";
import { Card, CardTitle, KeyValue } from "@/components/ui";
import { useAction } from "@/components/forms/action-form";
import { logInteraction } from "@/server/actions/contacts";

/**
 * The rolling brief, editable in place (owner, 2026-12-03: "edit inside of it, not
 * separated"). The brief stays derived (§4): Save writes the agent's version into the
 * contact's history as a correction note (hidden from the log since 2026-12-07), the rebuild job reads it (rolling-brief.v2
 * makes it win over older material), and the edited text shows straight away meanwhile.
 */
export type BriefData = {
  brief: string | null;
  type: string | null;
  budgetBand: string | null;
  timeline: string | null;
  sentiment: string | null;
  confidence: number | null;
  blockers: string[];
  rebuiltLabel: string;
  rebuiltAt: string;
};

type Draft = { brief: string; type: string; budgetBand: string; timeline: string; blockers: string };

const toDraft = (d: BriefData): Draft => ({
  brief: d.brief ?? "",
  type: d.type ?? "",
  budgetBand: d.budgetBand ?? "",
  timeline: d.timeline ?? "",
  blockers: d.blockers.join("; "),
});

export function BriefCard({ contactId, data }: { contactId: string; data: BriefData }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<Draft>(() => toDraft(data));
  const [shown, setShown] = React.useState<Draft | null>(null);
  const rebuiltRef = React.useRef(data.rebuiltAt);

  // When the rebuilt brief arrives, it replaces the interim edited text.
  React.useEffect(() => {
    if (data.rebuiltAt !== rebuiltRef.current) {
      rebuiltRef.current = data.rebuiltAt;
      setShown(null);
    }
  }, [data.rebuiltAt]);

  const a = useAction(logInteraction, {
    refreshOnSuccess: false,
    onSuccess: () => {
      setShown(draft);
      setEditing(false);
      for (const ms of [8000, 20000, 40000, 60000, 90000, 120000]) setTimeout(() => router.refresh(), ms);
    },
  });

  function save() {
    const before = toDraft(data);
    const lines: string[] = [];
    if (draft.brief.trim() !== before.brief.trim()) lines.push(`Corrected brief: ${draft.brief.trim()}`);
    if (draft.type.trim() !== before.type) lines.push(`Intent: ${draft.type.trim() || "unknown"}`);
    if (draft.budgetBand.trim() !== before.budgetBand) lines.push(`Budget: ${draft.budgetBand.trim() || "unknown"}`);
    if (draft.timeline.trim() !== before.timeline) lines.push(`Timeline: ${draft.timeline.trim() || "unknown"}`);
    if (draft.blockers.trim() !== before.blockers) lines.push(`Blockers: ${draft.blockers.trim() || "none"}`);
    if (!lines.length) {
      setEditing(false);
      return;
    }
    a.run({ contactId, channel: "manual", direction: "out", subject: "Correction to the brief (from the agent)", body: lines.join("\n") });
  }

  const v = shown;
  const field = "w-full rounded-md border surface-3 px-2 py-1 text-[16px] sm:text-[13.5px] outline-none focus:border-[var(--accent)]";
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft((d) => ({ ...d, [k]: e.target.value }));

  return (
    <Card className="border-[#4a3aa7]/25 bg-[#4a3aa7]/[0.04]">
      <div className="flex items-center gap-2 mb-2">
        <Sparkles size={14} className="text-[#4a3aa7] dark:text-[#a79bf0]" />
        <CardTitle>Rolling brief</CardTitle>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              a.reset();
              setDraft(shown ?? toDraft(data));
              setEditing(true);
            }}
            className="inline-flex items-center gap-1 rounded-md border surface-2 text-[12.5px] font-semibold px-2.5 min-h-7 hover:surface-3"
          >
            <Pencil size={12} /> Edit
          </button>
        )}
        <span className="text-3 text-[11.5px] ml-auto">{shown ? "updating…" : `rebuilt ${data.rebuiltLabel}`}</span>
      </div>

      {editing ? (
        <textarea value={draft.brief} onChange={set("brief")} rows={6} autoFocus className={`${field} leading-relaxed`} />
      ) : (
        <p className="text-[13.5px] leading-relaxed">{(v ? v.brief : data.brief) || "No brief built yet."}</p>
      )}

      <div className="mt-3 pt-3 border-t">
        {editing ? (
          <div className="grid sm:grid-cols-2 gap-3">
            {(
              [
                ["Intent", "type"],
                ["Budget band", "budgetBand"],
                ["Timeline", "timeline"],
                ["Blockers", "blockers"],
              ] as const
            ).map(([label, k]) => (
              <label key={k} className="block">
                <span className="block text-3 text-[11px] uppercase tracking-[0.06em] font-medium mb-1">{label}</span>
                <input value={draft[k]} onChange={set(k)} className={field} />
              </label>
            ))}
          </div>
        ) : (
          <KeyValue
            cols={3}
            items={[
              ["Intent", <span className="capitalize" key="i">{(v ? v.type : data.type) || "—"}</span>],
              ["Budget band", (v ? v.budgetBand : data.budgetBand) || "—"],
              ["Timeline", (v ? v.timeline : data.timeline) || "—"],
              ["Sentiment", <span className="capitalize" key="s">{data.sentiment ?? "—"}</span>],
              ["Confidence", data.confidence !== null ? data.confidence.toFixed(2) : "—"],
              ["Blockers", (v ? v.blockers : data.blockers.join("; ")) || "None"],
            ]}
          />
        )}
      </div>

      {editing && (
        <>
          {a.error && <p className="mt-2 text-[12.5px] text-[#b02f2f] dark:text-[#f08a8a]">{a.error}</p>}
          <div className="flex gap-2 mt-3">
            <button type="button" disabled={a.pending} onClick={save} className="rounded-md bg-[var(--accent)] text-white text-[13px] font-semibold px-3.5 min-h-8 disabled:opacity-50">
              {a.pending ? "Saving…" : "Save"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="rounded-md border surface-2 text-[13px] px-3.5 min-h-8">
              Cancel
            </button>
          </div>
        </>
      )}
      <p className="text-3 text-[11.5px] italic mt-3">Your edits stay when the brief is rebuilt.</p>
    </Card>
  );
}
