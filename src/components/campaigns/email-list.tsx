"use client";

import * as React from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { relative } from "@/lib/utils";
import { CampaignActions } from "@/components/forms/content-forms";

/**
 * "Your emails" as a sorted, filterable list (owner, 2026-12-03, approved preview).
 * Grouped by what to do next: Needs my OK, Being written, Problems, Done, Cancelled
 * (folded). The state shown is derived from the real counts, so an email whose drafts
 * all went out reads "Sent" even if the campaign row still says in_approval.
 */
export type EmailRow = {
  id: string;
  name: string;
  listingId: string | null;
  address: string | null;
  channel: string;
  status: string;
  createdAt: Date | string;
  recipients: number;
  approved: number;
  pending: number;
  drafting: number;
  blocked: number;
  opened: number;
  replied: number;
};

type Group = "needs" | "writing" | "problems" | "done" | "cancelled";

function groupOf(c: EmailRow): Group {
  if (c.status === "cancelled") return "cancelled";
  if (c.pending > 0) return "needs";
  if (c.drafting > 0 || c.status === "draft" || c.status === "sending") return "writing";
  if (c.blocked > 0) return "problems";
  return "done";
}

const GROUPS: { key: Group; title: string; tab: string; pill: string; cls: string }[] = [
  { key: "needs", title: "Needs my OK · do these first", tab: "Needs my OK", pill: "Needs my OK", cls: "bg-[#fff3d1] text-[#9a6a00] dark:bg-[#3a3016] dark:text-[#f0c14b]" },
  { key: "writing", title: "Being written or sending", tab: "Sending", pill: "Being written", cls: "bg-[var(--accent)]/10 text-[var(--accent)]" },
  { key: "problems", title: "Problems", tab: "Problems", pill: "Skipped", cls: "bg-[#fde4dc] text-[#b3341a] dark:bg-[#3a1d16] dark:text-[#f08a6a]" },
  { key: "done", title: "Done", tab: "Done", pill: "Sent", cls: "bg-[#e3f4ea] text-[#1f7a4d] dark:bg-[#173527] dark:text-[#5fd39a]" },
  { key: "cancelled", title: "Cancelled", tab: "Cancelled", pill: "Cancelled", cls: "surface-2 text-2" },
];

type Sort = "new" | "waiting" | "opens";

export function EmailList({ rows }: { rows: EmailRow[] }) {
  const [tab, setTab] = React.useState<Group | "all">("all");
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("new");
  const [showCancelled, setShowCancelled] = React.useState(false);

  const withGroup = rows.map((c) => ({ c, g: groupOf(c) }));
  const counts = Object.fromEntries(GROUPS.map((g) => [g.key, withGroup.filter((x) => x.g === g.key).length])) as Record<Group, number>;
  const needle = q.trim().toLowerCase();
  const shown = withGroup
    .filter((x) => tab === "all" || x.g === tab)
    .filter((x) => !needle || `${x.c.name} ${x.c.address ?? ""}`.toLowerCase().includes(needle))
    .sort((a, b) => {
      if (sort === "waiting") return b.c.pending - a.c.pending;
      if (sort === "opens") return rate(b.c) - rate(a.c);
      return new Date(b.c.createdAt).getTime() - new Date(a.c.createdAt).getTime();
    });

  return (
    <div>
      <div className="flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search emails or properties"
            className="w-full rounded-lg border surface-2 pl-9 pr-3 min-h-10 text-[16px] sm:text-[14px] outline-none focus:border-[var(--accent)]"
          />
        </div>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          aria-label="Sort"
          className="rounded-lg border surface-2 px-3 min-h-10 text-[14px]"
        >
          <option value="new">Newest first</option>
          <option value="waiting">Most waiting</option>
          <option value="opens">Best open rate</option>
        </select>
      </div>

      <div className="flex gap-2 mt-3 overflow-x-auto pb-1" role="tablist">
        {[{ key: "all" as const, tab: "All" }, ...GROUPS].map((g) => {
          const n = g.key === "all" ? rows.length : counts[g.key];
          const on = tab === g.key;
          const warn = g.key === "needs" && n > 0 && !on;
          return (
            <button
              key={g.key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(g.key)}
              className={`shrink-0 rounded-full border px-3.5 min-h-9 text-[13.5px] font-semibold inline-flex items-center gap-1.5 ${on ? "bg-[var(--text)] text-[var(--surface)] border-[var(--text)]" : "surface-2 hover:surface-3"}`}
            >
              {g.tab}
              <span className={`rounded-full px-1.5 text-[12px] ${on ? "bg-[var(--surface)] text-[var(--text)]" : warn ? "bg-[#fde7a6] text-[#7a5200]" : "surface-3"}`}>{n}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 surface border rounded-2xl overflow-hidden">
        {shown.length === 0 && <p className="p-5 text-2 text-[14px]">Nothing here.</p>}
        {GROUPS.map((g) => {
          const items = shown.filter((x) => x.g === g.key);
          if (!items.length) return null;
          const folded = g.key === "cancelled" && tab === "all" && !showCancelled;
          return (
            <div key={g.key}>
              <button
                type="button"
                disabled={g.key !== "cancelled" || tab !== "all"}
                onClick={() => setShowCancelled((s) => !s)}
                className="w-full flex justify-between px-4 py-2 surface-2 border-t first:border-t-0 text-[11.5px] font-bold uppercase tracking-[0.08em] text-3 text-left"
              >
                <span>
                  {g.title}
                  {g.key === "cancelled" ? ` · ${items.length}` : ""}
                </span>
                {g.key === "cancelled" && tab === "all" && <span>{folded ? "▸ show" : "▾ hide"}</span>}
              </button>
              {!folded && items.map(({ c }) => <Row key={c.id} c={c} g={g} />)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function rate(c: EmailRow) {
  return c.approved ? c.opened / c.approved : 0;
}

function Row({ c, g }: { c: EmailRow; g: (typeof GROUPS)[number] }) {
  const total = Math.max(c.recipients, 1);
  const sentPct = (c.approved / total) * 100;
  const waitPct = (c.pending / total) * 100;
  const title = c.name.replace(/^Matched buyers: /, "");
  const detail =
    g.key === "needs"
      ? `${c.pending} ${c.pending === 1 ? "draft" : "drafts"} waiting · ${c.approved} sent`
      : g.key === "writing"
        ? `${c.drafting} being written · ${c.approved} sent`
        : g.key === "problems"
          ? `${c.approved} sent · ${c.blocked} couldn't be written`
          : g.key === "cancelled"
            ? `${c.approved} of ${c.recipients} sent before cancelling`
            : `${c.approved} of ${c.recipients} sent${c.opened ? ` · ${c.opened} opened` : ""}${c.replied ? ` · ${c.replied} replied` : ""}`;

  return (
    <div className={`grid gap-2 sm:gap-4 sm:grid-cols-[130px_minmax(0,1fr)_210px_auto] items-center px-4 py-3 border-t ${g.key === "cancelled" ? "opacity-70" : ""}`}>
      <span className={`justify-self-start rounded-full px-2.5 py-0.5 text-[12.5px] font-bold ${g.cls}`}>
        {g.key === "problems" ? `${c.blocked} skipped` : g.pill}
      </span>
      <div className="min-w-0">
        <Link href={`/campaigns/${c.id}`} className="block text-[15px] font-bold leading-snug hover:underline underline-offset-2 truncate">
          {title}
        </Link>
        <span className="text-[12.5px] text-2">
          {c.address && c.listingId ? `${c.address} · ` : c.listingId ? "Property email · " : "General email · "}
          {relative(new Date(c.createdAt))}
        </span>
      </div>
      <div>
        <div className="h-2 rounded-full overflow-hidden flex bg-[var(--line)]" aria-hidden>
          <i className="block bg-[#1f7a4d]" style={{ width: `${sentPct}%` }} />
          <i className="block bg-[#e9b949]" style={{ width: `${waitPct}%` }} />
        </div>
        <p className="text-[12.5px] text-2 mt-1">{detail}</p>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        {g.key === "needs" ? (
          <Link href={`/campaigns/${c.id}/review`} className="rounded-lg bg-[var(--accent)] text-white text-[13px] font-bold px-3 min-h-8 inline-flex items-center">
            Review {c.pending}
          </Link>
        ) : (
          <Link href={`/campaigns/${c.id}`} className="rounded-lg border text-[13px] font-bold px-3 min-h-8 inline-flex items-center hover:surface-3">
            {g.key === "problems" ? `See ${c.blocked} skipped` : "Results"}
          </Link>
        )}
        <CampaignActions campaign={{ id: c.id, name: c.name, channel: c.channel, status: c.status, listingId: c.listingId }} />
      </div>
    </div>
  );
}
