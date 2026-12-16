"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Mail, RefreshCw } from "lucide-react";
import { inboxIgnore, inboxToContact, inboxToTask, scanInboxNow } from "@/server/actions/inbox";

/**
 * "From your inbox" (owner-approved 2026-12-16): the weekly Gmail scan's suggestions.
 * Each one is a click to keep (task / contact) or ignore. Nothing is saved without it.
 */
type Item = {
  id: string;
  kind: "opportunity" | "task" | "deadline" | "flagged" | null;
  priority: "high" | "normal";
  title: string;
  reason: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  dueDate: string | null;
  contactId: string | null;
  messageId: string;
};
const KIND: Record<string, { label: string; cls: string }> = {
  opportunity: { label: "💼 Opportunity", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  deadline: { label: "⏰ Deadline", cls: "bg-red-50 text-red-800 border-red-200" },
  task: { label: "✅ To do", cls: "bg-sky-50 text-sky-800 border-sky-200" },
  flagged: { label: "⭐ Flagged", cls: "bg-amber-50 text-amber-800 border-amber-200" },
};

type R = { ok: boolean; error?: string } | undefined;

export function InboxSuggestions({ items, total, lastAt, lastError }: { items: Item[]; total: number; lastAt: string | null; lastError: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [msg, setMsg] = React.useState<string | null>(null);

  async function run(key: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(key);
    setMsg(null);
    const r = (await fn().catch(() => undefined)) as R;
    setBusy(null);
    if (!r?.ok) return setMsg(r && r.error ? r.error : "Could not reach the server.");
    if (done) setMsg(done);
    router.refresh();
  }

  const when = lastAt
    ? new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "Australia/Adelaide" }).format(new Date(lastAt))
    : null;

  return (
    <section className="max-w-[1120px] mt-4 surface-2 border rounded-2xl p-4">
      <div className="flex items-center gap-3 flex-wrap">
        <span className="h-10 w-10 rounded-xl grid place-items-center bg-[var(--accent)] text-white shrink-0">
          <Mail size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-bold leading-tight">From your inbox{total ? ` · ${total}` : ""}</h2>
          <p className="text-2 text-[13px]">
            {lastError ? `Last scan failed: ${lastError}` : when ? `Checked Gmail ${when} · scans every Monday` : "Gmail is scanned every Monday morning"}
          </p>
        </div>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => run("scan", () => scanInboxNow({}), "Scanning Gmail… refresh the page in a minute or two.")}
          className="inline-flex items-center gap-1.5 rounded-[10px] border px-3 min-h-9 text-[13.5px] font-semibold hover:border-[var(--accent)] disabled:opacity-60"
        >
          {busy === "scan" ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Scan now
        </button>
      </div>
      {msg && <p className="mt-2 text-[13px] text-2">{msg}</p>}
      {items.length === 0 ? (
        <p className="mt-3 text-[13.5px] text-2">Nothing waiting. Opportunities, deadlines and starred emails will appear here.</p>
      ) : (
        <ul className="mt-3 grid gap-2 md:grid-cols-2">
          {items.map((it) => {
            const k = KIND[it.kind ?? "flagged"];
            return (
              <li key={it.id} className="rounded-xl border p-3 flex flex-col gap-1.5 min-w-0">
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span className={`text-[12px] rounded-full border px-2 py-0.5 ${k.cls}`}>{k.label}</span>
                  {it.priority === "high" && (
                    <span className="text-[12px] rounded-full border px-2 py-0.5 bg-red-50 text-red-800 border-red-200">High</span>
                  )}
                  {it.dueDate && <span className="text-[12px] text-2">Due {it.dueDate.split("-").reverse().join("/")}</span>}
                </div>
                <b className="text-[15px] leading-snug break-words">{it.title}</b>
                <span className="text-[13px] text-2 break-words">{it.reason}</span>
                <a
                  href={`https://mail.google.com/mail/u/0/#search/rfc822msgid%3A${encodeURIComponent(it.messageId.replace(/^<|>$/g, ""))}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[12.5px] text-2 underline underline-offset-2 break-all"
                >
                  {it.fromName || it.fromEmail} · {it.subject || "(no subject)"}
                </a>
                <div className="flex flex-wrap gap-2 mt-1">
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => run(it.id + "t", () => inboxToTask({ id: it.id }), "Task added.")}
                    className="rounded-[10px] bg-[var(--accent)] text-white px-3 min-h-9 text-[13.5px] font-bold disabled:opacity-60"
                  >
                    {busy === it.id + "t" ? "…" : "Add task"}
                  </button>
                  {!it.contactId && (
                    <button
                      type="button"
                      disabled={!!busy}
                      onClick={() => run(it.id + "c", () => inboxToContact({ id: it.id }), "Added to contacts.")}
                      className="rounded-[10px] border px-3 min-h-9 text-[13.5px] font-semibold disabled:opacity-60"
                    >
                      {busy === it.id + "c" ? "…" : "Add contact"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => run(it.id + "i", () => inboxIgnore({ id: it.id }))}
                    className="rounded-[10px] px-3 min-h-9 text-[13.5px] text-2 hover:underline disabled:opacity-60"
                  >
                    Ignore
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
