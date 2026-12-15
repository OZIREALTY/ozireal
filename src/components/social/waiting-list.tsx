"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useAction } from "@/components/forms/action-form";
import { Dot, NETS } from "./nets";
import { retrySocialPost, setSocialPostTime, unapproveSocialPost } from "@/server/actions/social";

/**
 * Waiting to go out (owner-approved preview, 2026-12-15): every approved version not yet
 * posted, soonest first, with Post now / Change time / Take back. Refreshes itself while
 * something is due so a post turns into "posted" without reloading.
 */
export type WaitingItem = {
  id: string;
  network: string;
  title: string;
  due: string;
  picked: boolean;
  imageReady: boolean;
  status: string;
  error: string | null;
};

const TZ = "Australia/Adelaide";

export function whenText(iso: string) {
  const d = new Date(iso);
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: TZ });
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 864e5);
  const time = d.toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit", timeZone: TZ });
  if (day(d) === day(now)) return `Today ${time}`;
  if (day(d) === day(tomorrow)) return `Tomorrow ${time}`;
  return `${d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: TZ })} ${time}`;
}

export function inText(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return "due now: posts within 5 minutes";
  const m = Math.round(ms / 60000);
  if (m < 60) return `in ${m} m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `in ${h} h ${m % 60} m`;
  return `in ${Math.round(h / 24)} days`;
}

function Row({ it }: { it: WaitingItem }) {
  const [edit, setEdit] = React.useState(false);
  const [at, setAt] = React.useState("");
  const time = useAction(setSocialPostTime, { onSuccess: () => setEdit(false) });
  const back = useAction(unapproveSocialPost);
  const retry = useAction(retrySocialPost);
  const busy = time.pending || back.pending || retry.pending;
  const label = NETS.find((n) => n.k === it.network)?.label ?? it.network;
  return (
    <tr className={`border-t align-top ${it.error ? "bg-[#fef2f2]" : ""}`}>
      <td className="py-2.5 pr-3 whitespace-nowrap">
        <b>{whenText(it.due)}</b>
        <div className="text-2 text-[12px]">{it.status === "posting" ? "posting now…" : inText(it.due)}{it.picked ? "" : " · best time"}</div>
      </td>
      <td className="py-2.5 pr-3 whitespace-nowrap"><span className="inline-flex items-center gap-1.5 font-semibold"><Dot net={it.network} />{label}</span></td>
      <td className="py-2.5 pr-3 min-w-[180px]">{it.title}</td>
      <td className="py-2.5 pr-3">
        {it.error ? (
          <span className="text-[#b91c1c] text-[12.5px]"><b>Not posted:</b> {it.error}</span>
        ) : it.imageReady ? (
          <span className="rounded-full bg-[#eef3ff] text-[#0034C8] text-[11.5px] font-bold px-2 py-0.5">Picture ready ✓</span>
        ) : (
          <span className="rounded-full bg-[#fff7ed] text-[#c2410c] text-[11.5px] font-bold px-2 py-0.5">Picture still designing</span>
        )}
      </td>
      <td className="py-2.5 text-right whitespace-nowrap">
        {it.status !== "posting" && (
          <div className="inline-flex flex-wrap justify-end gap-1.5">
            {it.error ? (
              <button type="button" disabled={busy} onClick={() => retry.run({ id: it.id })} className="rounded-lg bg-[var(--accent)] text-white text-[12px] font-bold px-2.5 py-1.5">Try again</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => time.run({ id: it.id, at: "now" })} className="rounded-lg bg-[var(--accent)] text-white text-[12px] font-bold px-2.5 py-1.5">Post now</button>
            )}
            <button type="button" disabled={busy} onClick={() => setEdit((e) => !e)} className="rounded-lg border text-[12px] font-bold px-2.5 py-1.5">Change time</button>
            <button type="button" disabled={busy} onClick={() => back.run({ id: it.id })} className="text-2 text-[12px] font-bold px-1.5 py-1.5">Take back</button>
          </div>
        )}
        {edit && (
          <div className="mt-1.5 inline-flex gap-1.5">
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="rounded-lg border surface-3 px-2 py-1 text-[12.5px]" />
            <button type="button" disabled={!at || busy} onClick={() => time.run({ id: it.id, at: new Date(at).toISOString() })} className="rounded-lg bg-[#14213d] text-white text-[12px] font-bold px-2.5 py-1">Save</button>
          </div>
        )}
        {(time.error || back.error || retry.error) && <p className="text-[12px] text-[#b91c1c] mt-1">{time.error || back.error || retry.error}</p>}
      </td>
    </tr>
  );
}

export function WaitingList({ items }: { items: WaitingItem[] }) {
  const router = useRouter();
  // Look again every minute while anything is due within the hour or posting.
  const soon = items.some((i) => i.status === "posting" || new Date(i.due).getTime() - Date.now() < 3600_000);
  React.useEffect(() => {
    if (!soon) return;
    const t = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [soon, router]);
  return (
    <div className="rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5 mb-4">
      <p className="text-[16px] font-bold mb-1">🕒 Waiting to go out</p>
      <p className="text-2 text-[12.5px] mb-3">Everything you approved that hasn&apos;t posted yet, soonest first.</p>
      {items.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-[13.5px] min-w-[720px]">
            <thead>
              <tr className="text-left text-3 text-[11px] uppercase tracking-wide">
                <th className="py-2 pr-3">When</th><th className="py-2 pr-3">Network</th><th className="py-2 pr-3">Post</th><th className="py-2 pr-3">Status</th><th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((it) => <Row key={it.id} it={it} />)}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-2 text-[13.5px] rounded-xl border border-dashed p-5 text-center">Nothing waiting. Approve a post on Create &amp; approve and it appears here with its time.</p>
      )}
    </div>
  );
}
