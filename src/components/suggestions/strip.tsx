import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { StripItem } from "@/server/queries/suggestions";
import { StripButtons, StripMergeButtons } from "./strip-buttons";

/**
 * The purple strip of AI suggestions at the top of a page (owner-approved preview,
 * 2026-11-29). Renders nothing when there is nothing to confirm.
 */
const ICON: Record<string, string> = { task: "📋", preference_change: "💰", intent_correction: "🎯" };
const KIND: Record<string, string> = { task: "Task", preference_change: "Preferences", intent_correction: "Correction" };

export function SuggestionStrip({
  title,
  items,
  total,
  merges = [],
  showContact = false,
  taskMode = false,
}: {
  title: string;
  items: StripItem[];
  total: number;
  merges?: { id: string; otherId: string; otherName: string; matchedOn: string }[];
  showContact?: boolean;
  taskMode?: boolean;
}) {
  const count = total + merges.length;
  if (!count) return null;
  return (
    <section className="mb-5 rounded-xl border border-[#d9ccf5] dark:border-[#4a3a7a] bg-gradient-to-br from-[#f5f0ff] to-transparent dark:from-[#2a2140] px-3 py-2.5">
      <div className="flex items-center gap-2 text-[13px] font-bold text-[#6a3fc8] dark:text-[#c4adff]">
        <Sparkles size={14} />
        {title}
        <span className="rounded-full bg-[#7a4fd6] text-white px-1.5 text-[11.5px]">{count}</span>
        <Link href="/confirm" className="ml-auto text-[12.5px] font-semibold underline underline-offset-2">
          See all suggestions →
        </Link>
      </div>
      {items.map((s) => (
        <div key={s.id} className="mt-2 flex flex-wrap sm:flex-nowrap items-center gap-2.5 rounded-[10px] border border-[#e6e0f5] dark:border-[#3a3150] surface-1 bg-white dark:bg-transparent px-2.5 py-2 text-[13.5px]">
          <span aria-hidden>{ICON[s.kind] ?? "✦"}</span>
          <div className="flex-1 min-w-0">
            <b className="block truncate">
              {!taskMode && KIND[s.kind] ? `${KIND[s.kind]}: ` : ""}
              {s.summary}
            </b>
            <small className="block text-2 text-[12px] truncate">
              {s.after && s.after !== s.summary ? `${s.after} · ` : ""}
              {showContact && (
                <>
                  <Link href={`/contacts/${s.contactId}`} className="underline underline-offset-2">{s.contactName || "Contact"}</Link>
                  {s.from ? " · " : ""}
                </>
              )}
              {s.from ? `from "${s.from}"` : ""}
            </small>
          </div>
          <StripButtons id={s.id} okLabel={s.kind === "task" ? "Add task" : "Confirm"} />
        </div>
      ))}
      {total > items.length && (
        <p className="mt-2 text-[12.5px] text-2">
          and {total - items.length} more on <Link href="/confirm" className="underline">AI suggestions to confirm</Link>
        </p>
      )}
      {merges.map((m) => (
        <div key={m.id} className="mt-2 flex flex-wrap sm:flex-nowrap items-center gap-2.5 rounded-[10px] border border-[#e6e0f5] dark:border-[#3a3150] bg-white dark:bg-transparent px-2.5 py-2 text-[13.5px]">
          <span aria-hidden>👥</span>
          <div className="flex-1 min-w-0">
            <b className="block truncate">
              Possible duplicate: <Link href={`/contacts/${m.otherId}`} className="underline underline-offset-2">{m.otherName}</Link>
            </b>
            <small className="block text-2 text-[12px] truncate">{m.matchedOn || "Merge keeps the older record"}</small>
          </div>
          <StripMergeButtons id={m.id} />
        </div>
      ))}
    </section>
  );
}

/** The one-line version, for list pages. */
export function SuggestionLine({ text, href }: { text: string; href: string }) {
  return (
    <Link href={href} className="mb-5 flex items-center gap-2 rounded-xl border border-[#d9ccf5] dark:border-[#4a3a7a] bg-gradient-to-br from-[#f5f0ff] to-transparent dark:from-[#2a2140] px-3 py-2.5 text-[13px] font-bold text-[#6a3fc8] dark:text-[#c4adff] hover:opacity-90">
      <Sparkles size={14} />
      <span className="flex-1 min-w-0">{text}</span>
      <span className="text-[12.5px] font-semibold underline underline-offset-2">Review →</span>
    </Link>
  );
}
