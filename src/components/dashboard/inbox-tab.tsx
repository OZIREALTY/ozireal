"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, RefreshCw } from "lucide-react";
import { DateApply } from "@/components/ui/date-apply";
import { openAssistant } from "@/components/assistant/ask-button";
import {
  inboxBlockSender,
  inboxRelabel,
  inboxSetStatus,
  inboxSnooze,
  inboxToContact,
  inboxToTasks,
  scanInboxNow,
} from "@/server/actions/inbox";
import type { InboxRow, InboxTab as Data } from "@/server/queries/inbox";

/**
 * "From inbox" (owner-approved preview, 2026-12-16): the weekly Gmail scan's suggestions
 * as a Do Now tab, with type / show / sender / sort / search filters, bulk actions and a
 * menu per card. Every change is a click and most can be undone; nothing sends mail.
 */
type Kind = "opportunity" | "deadline" | "task" | "flagged";
type Show = "open" | "snoozed" | "done" | "ignored" | "blocked";
type R = { ok: boolean; error?: string } | undefined;

const KIND: Record<Kind, { l: string; cls: string }> = {
  opportunity: { l: "💼 Opportunity", cls: "bg-[#E9F8EF] text-[#17663A] dark:bg-[#123222] dark:text-[#7FD9A4]" },
  deadline: { l: "⏰ Deadline", cls: "bg-[#FDECEC] text-[#9B1C1C] dark:bg-[#3D1C17] dark:text-[#FF8F78]" },
  task: { l: "✅ To do", cls: "bg-[#E6EEFC] text-[#0B4FB3] dark:bg-[#182C4F] dark:text-[#8DB5FF]" },
  flagged: { l: "⭐ Starred", cls: "bg-[#FFF4DC] text-[#8A5A00] dark:bg-[#3A2C12] dark:text-[#FFC266]" },
};
const KINDS: Kind[] = ["opportunity", "deadline", "task", "flagged"];
const chip = (on: boolean) =>
  `rounded-full border px-3 min-h-8 text-[13px] font-semibold ${on ? "border-[var(--text)] bg-[var(--text)] text-[var(--surface-2)]" : "surface-2 text-2"}`;
const sel = "rounded-[10px] border surface-2 px-2 min-h-9 text-[13px] font-semibold";
const b1 = "rounded-[10px] bg-[var(--accent)] text-white px-3 min-h-9 text-[13.5px] font-bold disabled:opacity-60 inline-flex items-center";
const b2 = "rounded-[10px] border surface-2 px-3 min-h-9 text-[13.5px] font-semibold disabled:opacity-60 inline-flex items-center";
const b3 = "rounded-[10px] px-3 min-h-9 text-[13.5px] text-2 hover:underline disabled:opacity-60";
const mi = "block w-full text-left px-3 py-2 rounded-lg text-[14px] hover:surface-3";

const fmtDay = (d: Date | string) =>
  new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "Australia/Adelaide" }).format(new Date(d));
const gmailHref = (id: string) => `https://mail.google.com/mail/u/0/#search/rfc822msgid%3A${encodeURIComponent(id.replace(/^<|>$/g, ""))}`;
function at(days: number, hour: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
}
function nextMonday() {
  const d = at(1, 9);
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
  return d;
}

export function inboxOpenCount(d: Data) {
  const now = Date.now();
  return d.items.filter((i) => i.status === "open" && !(i.snoozedUntil && new Date(i.snoozedUntil).getTime() > now)).length;
}

export function InboxTab({ data, onToast }: { data: Data; onToast: (msg: string, undo?: () => Promise<void>) => void }) {
  const router = useRouter();
  const [kind, setKind] = React.useState<Kind | "all">("all");
  const [show, setShow] = React.useState<Show>("open");
  const [sender, setSender] = React.useState<"any" | "crm" | "new">("any");
  const [sort, setSort] = React.useState<"urgent" | "new" | "due">("urgent");
  const [q, setQ] = React.useState("");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [menu, setMenu] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [scanning, setScanning] = React.useState(false);

  // After Scan now, refresh until the scan reports back (up to ~4 minutes).
  const scanFrom = React.useRef<string | null>(null);
  const toastRef = React.useRef(onToast);
  toastRef.current = onToast;
  React.useEffect(() => {
    if (!scanning) return;
    if (data.lastAt && scanFrom.current && data.lastAt > scanFrom.current) {
      setScanning(false);
      toastRef.current(data.lastError ? `Scan failed: ${data.lastError}` : "Inbox checked");
      return;
    }
    const t = window.setTimeout(() => router.refresh(), 15000);
    const stop = window.setTimeout(() => setScanning(false), 240000);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(stop);
    };
  }, [scanning, data.lastAt, data.lastError, router]);

  const now = Date.now();
  const snoozed = (i: InboxRow) => !!i.snoozedUntil && new Date(i.snoozedUntil).getTime() > now;
  const inShow = (i: InboxRow) =>
    show === "open" ? i.status === "open" && !snoozed(i) : show === "snoozed" ? i.status === "open" && snoozed(i) : i.status === show;
  const base = data.items.filter(inShow).filter((i) => sender === "any" || (sender === "crm" ? !!i.contactId : !i.contactId));
  const needle = q.trim().toLowerCase();
  const list = base
    .filter((i) => kind === "all" || (i.kind ?? "flagged") === kind)
    .filter((i) => !needle || [i.title, i.reason, i.fromName, i.fromEmail, i.subject].join(" ").toLowerCase().includes(needle))
    .sort((a, b) => {
      if (sort === "new") return new Date(b.receivedAt ?? 0).getTime() - new Date(a.receivedAt ?? 0).getTime();
      const da = a.dueDate ?? "9999", db = b.dueDate ?? "9999";
      if (sort === "due") return da.localeCompare(db);
      const p = Number(b.priority === "high") - Number(a.priority === "high");
      return p || da.localeCompare(db) || new Date(b.receivedAt ?? 0).getTime() - new Date(a.receivedAt ?? 0).getTime();
    });
  const countKind = (k: Kind | "all") => base.filter((i) => k === "all" || (i.kind ?? "flagged") === k).length;
  const counts = {
    open: data.items.filter((i) => i.status === "open" && !snoozed(i)).length,
    snoozed: data.items.filter((i) => i.status === "open" && snoozed(i)).length,
    done: data.items.filter((i) => i.status === "done").length,
    ignored: data.items.filter((i) => i.status === "ignored").length,
  };
  const chosen = [...picked].filter((id) => list.some((i) => i.id === id));

  async function run(key: string, fn: () => Promise<unknown>, msg?: string, undo?: () => Promise<unknown>) {
    setBusy(key);
    setMenu(null);
    const r = (await fn().catch(() => undefined)) as R;
    setBusy(null);
    if (!r?.ok) return onToast(r?.error ?? "Could not reach the server.");
    setPicked(new Set());
    if (msg) onToast(msg, undo ? async () => { await undo(); router.refresh(); } : undefined);
    router.refresh();
  }

  async function scan() {
    setBusy("scan");
    const r = (await scanInboxNow({}).catch(() => undefined)) as R;
    setBusy(null);
    if (!r?.ok) return onToast(r?.error ?? "Could not reach the server.");
    scanFrom.current = new Date(Date.now() - 5000).toISOString();
    setScanning(true);
    onToast("Scanning Gmail… the list updates by itself");
  }

  const ignore = (idsIn: string[]) =>
    run("ign", () => inboxSetStatus({ ids: idsIn, status: "ignored" }), idsIn.length === 1 ? "Ignored" : `${idsIn.length} ignored`, () => inboxSetStatus({ ids: idsIn, status: "open" }));
  const snooze = (idsIn: string[], d: Date, label: string) =>
    run("snz", () => inboxSnooze({ ids: idsIn, until: d }), `Snoozed until ${label}`, () => inboxSnooze({ ids: idsIn, until: null }));
  const toTasks = (idsIn: string[]) => run("tsk", () => inboxToTasks({ ids: idsIn }), idsIn.length === 1 ? "Task added" : `${idsIn.length} tasks added`);

  const nextScan = (() => {
    const d = new Date();
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
    return fmtDay(d);
  })();

  function Menu({ i }: { i: InboxRow }) {
    const open = menu === i.id;
    const k = (i.kind ?? "flagged") as Kind;
    return (
      <div className="absolute top-3 right-3 z-10">
        <button type="button" aria-label="More" aria-expanded={open} onClick={() => setMenu(open ? null : i.id)} className="grid place-items-center w-9 h-9 lg:w-8 lg:h-8 rounded-[10px] border surface-2 hover:surface-3">
          <MoreHorizontal size={16} />
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} />
            <div className="absolute right-0 mt-1 z-50 w-[260px] surface-2 border rounded-xl shadow-lg p-1.5 max-h-[70vh] overflow-auto">
              <button
                type="button"
                className={mi}
                onClick={() => {
                  setMenu(null);
                  openAssistant({
                    send: `Open the email from ${i.fromName || i.fromEmail} <${i.fromEmail}> with subject "${i.subject}" (Gmail search: rfc822msgid:${i.messageId.replace(/^<|>$/g, "")}). Summarise it in a few lines, and if it needs an answer, draft a reply for my approval.`,
                  });
                }}
              >
                ✨ Ask Assistant about this email
              </button>
              {i.status === "open" && (
                <>
                  <hr className="my-1" />
                  <p className="px-3 pt-1 text-[12px] font-bold text-3 uppercase tracking-wide">Snooze</p>
                  <button type="button" className={mi} onClick={() => snooze([i.id], at(1, 9), "tomorrow 9 am")}>💤 Tomorrow morning</button>
                  <button type="button" className={mi} onClick={() => snooze([i.id], nextMonday(), "Monday 9 am")}>💤 Next Monday</button>
                  <div className="px-3 py-1.5">
                    <DateApply label="Pick a date" min={new Date().toISOString().slice(0, 10)} onApply={(d) => snooze([i.id], d, fmtDay(d))} />
                  </div>
                  {snoozed(i) && <button type="button" className={mi} onClick={() => run("wake", () => inboxSnooze({ ids: [i.id], until: null }), "Back in the list")}>⏰ Wake it now</button>}
                  <hr className="my-1" />
                  <p className="px-3 pt-1 text-[12px] font-bold text-3 uppercase tracking-wide">Change type</p>
                  {KINDS.filter((x) => x !== k).map((x) => (
                    <button key={x} type="button" className={mi} onClick={() => run("rel", () => inboxRelabel({ id: i.id, kind: x }), `Now: ${KIND[x].l}`)}>
                      {KIND[x].l}
                    </button>
                  ))}
                  <button type="button" className={mi} onClick={() => run("pri", () => inboxRelabel({ id: i.id, priority: i.priority === "high" ? "normal" : "high" }), i.priority === "high" ? "Marked normal" : "Marked high priority")}>
                    {i.priority === "high" ? "⚪ Mark normal priority" : "🔴 Mark high priority"}
                  </button>
                </>
              )}
              {i.fromEmail && (
                <>
                  <hr className="my-1" />
                  <button
                    type="button"
                    className={mi}
                    onClick={() => run("blk", () => inboxBlockSender({ email: i.fromEmail }), `${i.fromEmail} won't be suggested again`, () => inboxBlockSender({ email: i.fromEmail, undo: true }))}
                  >
                    🚫 Never suggest this sender
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="surface-2 border rounded-2xl p-3.5 lg:p-3">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold">📬 From inbox · {counts.open} open</p>
          <p className="text-2 text-[13px]">
            {data.lastError
              ? `Last scan failed: ${data.lastError}`
              : `${data.lastAt ? `Checked Gmail ${fmtDay(data.lastAt)}` : "Not scanned yet"} · next scan ${nextScan}, 6:30 am`}
          </p>
        </div>
        <button type="button" disabled={busy === "scan" || scanning} onClick={scan} className={b2}>
          {busy === "scan" || scanning ? <Loader2 size={14} className="animate-spin mr-1.5" /> : <RefreshCw size={14} className="mr-1.5" />}
          {scanning ? "Scanning…" : "Scan now"}
        </button>
      </div>

      <div className="mt-3 pt-3 border-t grid gap-2.5">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type">
          {(["all", ...KINDS] as const).map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
              {k === "all" ? "All" : KIND[k].l} <span className="opacity-70">{countKind(k)}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 items-center">
          <select value={show} onChange={(e) => { setShow(e.target.value as Show); setPicked(new Set()); }} aria-label="Show" className={sel}>
            <option value="open">Open ({counts.open})</option>
            <option value="snoozed">Snoozed ({counts.snoozed})</option>
            <option value="done">Done, last 14 days ({counts.done})</option>
            <option value="ignored">Ignored ({counts.ignored})</option>
            <option value="blocked">Blocked senders ({data.blocked.length})</option>
          </select>
          {show !== "blocked" && (
            <>
              <select value={sender} onChange={(e) => setSender(e.target.value as typeof sender)} aria-label="Sender" className={sel}>
                <option value="any">Any sender</option>
                <option value="crm">Already in CRM</option>
                <option value="new">New people only</option>
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Order" className={sel}>
                <option value="urgent">Most urgent first</option>
                <option value="new">Newest first</option>
                <option value="due">Due date</option>
              </select>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or subject…" className="rounded-[10px] border surface-2 px-3 min-h-9 text-[14px] flex-1 min-w-[200px]" />
            </>
          )}
        </div>
        {show !== "blocked" && list.length > 0 && (show === "open" || show === "snoozed" || show === "ignored") && (
          <div className="flex flex-wrap items-center gap-2 text-[13.5px]">
            <label className="inline-flex items-center gap-1.5 font-semibold">
              <input
                type="checkbox"
                checked={chosen.length > 0 && chosen.length === list.length}
                onChange={(e) => setPicked(e.target.checked ? new Set(list.map((i) => i.id)) : new Set())}
              />
              Select all
            </label>
            {chosen.length > 0 && (
              <>
                <b>{chosen.length} selected →</b>
                {show === "ignored" ? (
                  <button type="button" className={b1} onClick={() => run("rst", () => inboxSetStatus({ ids: chosen, status: "open" }), "Restored")}>Restore</button>
                ) : (
                  <>
                    <button type="button" disabled={!!busy} className={b1} onClick={() => toTasks(chosen)}>Add tasks</button>
                    <button type="button" disabled={!!busy} className={b2} onClick={() => snooze(chosen, nextMonday(), "Monday 9 am")}>Snooze to Monday</button>
                    <button type="button" disabled={!!busy} className={b2} onClick={() => ignore(chosen)}>Ignore</button>
                  </>
                )}
                <button type="button" className={b3} onClick={() => setPicked(new Set())}>Clear</button>
              </>
            )}
          </div>
        )}
      </div>

      {show === "blocked" ? (
        data.blocked.length === 0 ? (
          <p className="text-center text-2 py-6 text-[14px]">No blocked senders. Use ··· → Never suggest this sender on a card.</p>
        ) : (
          <ul className="mt-3 divide-y border rounded-xl">
            {data.blocked.map((e) => (
              <li key={e} className="flex items-center gap-3 px-3 py-2">
                <span className="flex-1 min-w-0 break-all text-[14px]">{e}</span>
                <button type="button" className={b2} onClick={() => run("unb", () => inboxBlockSender({ email: e, undo: true }), `${e} can be suggested again`)}>Allow again</button>
              </li>
            ))}
          </ul>
        )
      ) : list.length === 0 ? (
        <p className="text-center text-2 py-6 text-[14px]">
          {show === "open" && !data.items.length ? "Nothing yet. Opportunities, deadlines and starred emails appear here after a scan." : "Nothing here with these filters."}
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 lg:gap-2.5">
          {list.map((i) => {
            const k = (i.kind ?? "flagged") as Kind;
            const on = picked.has(i.id);
            return (
              <article key={i.id} className={`relative surface-2 border rounded-2xl p-4 lg:p-3 pr-14 lg:pr-12 lg:rounded-xl flex flex-col gap-1.5 ${on ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : ""}`}>
                <Menu i={i} />
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold ${KIND[k].cls}`}>{KIND[k].l}</span>
                  {i.priority === "high" && <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-bold bg-[#FDE7E2] text-[#A12A12] dark:bg-[#3D1C17] dark:text-[#FF8F78]">● High</span>}
                  {i.dueDate && <span className="text-[12.5px] text-2 font-semibold">Due {i.dueDate.split("-").reverse().join("/")}</span>}
                  {snoozed(i) && <span className="text-[12.5px] text-3">💤 until {fmtDay(i.snoozedUntil!)}</span>}
                </div>
                <label className="flex items-start gap-2 cursor-pointer">
                  {i.status !== "done" && (
                    <input
                      type="checkbox"
                      className="mt-1.5 shrink-0"
                      checked={on}
                      onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })}
                    />
                  )}
                  <b className="text-[16px] lg:text-[15px] leading-snug break-words">{i.title}</b>
                </label>
                {i.reason && <p className="text-[14px] lg:text-[13.5px] text-2 break-words">{i.reason}</p>}
                <a href={gmailHref(i.messageId)} target="_blank" rel="noreferrer" className="text-[13px] text-2 underline underline-offset-2 break-words">
                  ✉ {i.fromName || i.fromEmail}{i.contactId ? " (in CRM)" : ""} · {i.subject || "(no subject)"}{i.receivedAt ? ` · ${fmtDay(i.receivedAt)}` : ""}
                </a>
                {i.attachments.length > 0 && <p className="text-[13px] break-words">📎 {i.attachments.join(", ")}</p>}
                <div className="flex flex-wrap gap-2 mt-1">
                  {i.status === "open" && (
                    <button type="button" disabled={!!busy} className={b1} onClick={() => toTasks([i.id])}>✓ Add task</button>
                  )}
                  {i.status === "done" && i.taskId && <Link href="/tasks" className={b1}>Open tasks</Link>}
                  {i.contactId ? (
                    <Link href={`/contacts/${i.contactId}`} className={b2}>Open contact</Link>
                  ) : (
                    i.status !== "ignored" && (
                      <button type="button" disabled={!!busy} className={b2} onClick={() => run("con" + i.id, () => inboxToContact({ id: i.id }), "Added to contacts")}>+ Add contact</button>
                    )
                  )}
                  <a href={gmailHref(i.messageId)} target="_blank" rel="noreferrer" className={b2}>Open email</a>
                  {i.status === "open" && <button type="button" disabled={!!busy} className={b3} onClick={() => ignore([i.id])}>Ignore</button>}
                  {i.status === "ignored" && <button type="button" disabled={!!busy} className={b2} onClick={() => run("rst", () => inboxSetStatus({ ids: [i.id], status: "open" }), "Restored")}>Restore</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
