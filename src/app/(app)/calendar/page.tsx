import Link from "next/link";
import { currentTenantId } from "@/db";
import { PageHeader } from "@/components/ui";
import { getMeetings, type Meeting } from "@/server/queries/meetings";
import { freeSlots, getRules, adelaideDate } from "@/server/booking/slots";
import { calendarConnected } from "@/server/gcal/google";
import { MeetingRow } from "@/components/meetings/meeting-row";
import { HoursEditor } from "@/components/meetings/hours-editor";
import { WeekTab } from "./week";
import { NewMeetingButton } from "@/components/meetings/new-meeting";
import { contactOptions } from "@/server/queries/pickers";

export const dynamic = "force-dynamic";

/**
 * Meetings (owner, 2026-12-04, approved preview): website bookings, open hours that the
 * website follows, and what needs doing before and after each meeting. The old seven-day
 * view is kept as the "Calendar week" tab.
 */
const TABS = [
  ["upcoming", "Upcoming"],
  ["past", "Past"],
  ["cancelled", "Cancelled"],
  ["hours", "Open hours & settings"],
  ["week", "Calendar week"],
] as const;
type Tab = (typeof TABS)[number][0];

const TZ = "Australia/Adelaide";
const dayHead = (d: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(d);

function byDay(list: Meeting[]) {
  const out = new Map<string, Meeting[]>();
  for (const m of list) {
    const k = dayHead(new Date(m.startsAt));
    out.set(k, [...(out.get(k) ?? []), m]);
  }
  return [...out.entries()];
}

export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: raw } = await searchParams;
  const tab: Tab = (TABS.find(([k]) => k === raw)?.[0] ?? "upcoming") as Tab;
  const tenantId = await currentTenantId();
  const [meetings, connected, rules, contactOpts] = await Promise.all([getMeetings(), calendarConnected(tenantId), getRules(tenantId), contactOptions()]);

  const now = Date.now();
  const upcoming = meetings.filter((m) => m.status === "booked" && new Date(m.endsAt).getTime() > now).reverse();
  const past = meetings.filter((m) => m.status === "booked" && new Date(m.endsAt).getTime() <= now);
  const needs = past.filter((m) => !m.outcome);
  const cancelled = meetings.filter((m) => m.status === "cancelled");
  const next = upcoming[0];
  const weekEnd = now + 7 * 86400_000;
  const month = (d: Date | null) => !!d && new Date(d).getTime() > now - 30 * 86400_000;
  const kpis = [
    [upcoming.filter((m) => new Date(m.startsAt).getTime() < weekEnd).length, "in the next 7 days"],
    [upcoming.filter((m) => !m.knownBefore && m.priorBookings === 0).length, "new people coming"],
    [cancelled.filter((m) => month(m.cancelledAt)).length, "cancelled in 30 days"],
    [past.filter((m) => m.outcome === "no_show" && month(m.startsAt)).length, "no-shows in 30 days"],
  ] as const;

  let preview: { key: string; n: number }[] = [];
  if (tab === "hours" && connected) {
    const days = await freeSlots(tenantId, new Date(), rules).catch(() => []);
    preview = Array.from({ length: 14 }, (_, i) => {
      const key = adelaideDate(new Date(now + i * 86400_000)).key;
      return { key, n: days.find((d) => d.date === key)?.slots.length ?? 0 };
    });
  }
  const minsTo = next ? Math.round((new Date(next.startsAt).getTime() - now) / 60000) : 0;

  return (
    <>
      <PageHeader
        title="Meetings"
        subtitle="Website bookings, your open hours, and what to do before and after each meeting."
        actions={connected ? <NewMeetingButton contacts={contactOpts} topics={rules.topics} /> : undefined}
      />

      <div className="flex gap-2 overflow-x-auto pb-1 mb-4" role="tablist">
        {TABS.map(([k, label]) => {
          const n = k === "upcoming" ? upcoming.length : k === "past" ? needs.length : k === "cancelled" ? cancelled.length : 0;
          return (
            <Link
              key={k}
              href={`/calendar?tab=${k}`}
              role="tab"
              aria-selected={tab === k}
              className={`shrink-0 rounded-full border px-3.5 min-h-9 inline-flex items-center gap-1.5 text-[13.5px] font-semibold ${tab === k ? "bg-[var(--text)] text-[var(--surface)] border-[var(--text)]" : "surface-2 hover:surface-3"}`}
            >
              {label}
              {n > 0 && <span className={`rounded-full px-1.5 text-[12px] ${k === "past" ? "bg-[#fde7a6] text-[#7a5200]" : tab === k ? "bg-[var(--surface)] text-[var(--text)]" : "surface-3"}`}>{n}</span>}
            </Link>
          );
        })}
      </div>

      {tab !== "week" && (
        <div className="space-y-2 mb-4">
          {next && minsTo < 24 * 60 && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#f0d58a] bg-[#fff3d1] dark:bg-[#3a3016] dark:border-[#6b5a22] px-3.5 py-2.5 text-[14px]">
              ⏰ <b>Next:</b>
              {next.contactId ? <Link href={`/contacts/${next.contactId}`} className="font-bold underline underline-offset-2">{next.firstName} {next.lastName}</Link> : <b>{next.firstName} {next.lastName}</b>}
              {minsTo < 60 ? `in ${Math.max(minsTo, 0)} min` : `at ${new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(next.startsAt))}`} · {next.topic}
              {next.meetUrl && <a href={next.meetUrl} target="_blank" rel="noopener" className="ml-auto rounded-lg bg-[#1a73e8] text-white text-[12.5px] font-bold px-3 min-h-8 inline-flex items-center">Join Meet</a>}
            </div>
          )}
          {needs.length > 0 && (
            <Link href="/calendar?tab=past" className="flex items-center gap-2 rounded-xl border border-[#f0d58a] bg-[#fff3d1] dark:bg-[#3a3016] dark:border-[#6b5a22] px-3.5 py-2.5 text-[14px]">
              📝 {needs.length} past {needs.length === 1 ? "meeting has" : "meetings have"} no outcome yet. Add one so the follow-up isn&apos;t lost.
            </Link>
          )}
          {connected ? (
            <div className="rounded-xl border border-[#b9e2c8] bg-[#e3f4ea] dark:bg-[#173527] dark:border-[#2c5a40] px-3.5 py-2.5 text-[14px] text-[#1f6b45] dark:text-[#5fd39a]">✓ Google Calendar connected · the website offers free times {rules.daysAhead} days ahead</div>
          ) : (
            <div className="rounded-xl border border-[#efc2bd] bg-[#fde8e8] dark:bg-[#3a1c1c] px-3.5 py-2.5 text-[14px] text-[#a12a2a] dark:text-[#f3a3a3]">
              Google Calendar is not connected, so the website shows the request form. <Link href="/api/google-calendar/connect" className="font-bold underline">Connect</Link>
            </div>
          )}
        </div>
      )}

      {(tab === "upcoming" || tab === "past" || tab === "cancelled") && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {kpis.map(([n, label]) => (
            <div key={label} className="surface border rounded-xl px-3.5 py-2.5">
              <b className="text-[22px] block tabular">{n}</b>
              <span className="text-2 text-[13px]">{label}</span>
            </div>
          ))}
        </div>
      )}

      {tab === "upcoming" && (
        <section>
          {upcoming.length === 0 && <p className="text-2">No meetings booked yet.</p>}
          {byDay(upcoming).map(([d, list]) => (
            <div key={d}>
              <p className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-3 mt-3 mb-1.5">{d}</p>
              {list.map((m) => <MeetingRow key={m.id} m={m} mode="upcoming" />)}
            </div>
          ))}
        </section>
      )}

      {tab === "past" && (
        <section>
          {needs.length > 0 && <h2 className="font-bold text-[16px] mb-2">Needs an outcome</h2>}
          {needs.map((m) => (
            <div key={m.id}>
              <p className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-3 mt-2 mb-1">{dayHead(new Date(m.startsAt))}</p>
              <MeetingRow m={m} mode="needs" />
            </div>
          ))}
          <h2 className="font-bold text-[16px] mt-4 mb-2">Done</h2>
          {past.filter((m) => m.outcome).length === 0 && <p className="text-2">Nothing here yet.</p>}
          {byDay(past.filter((m) => m.outcome)).map(([d, list]) => (
            <div key={d}>
              <p className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-3 mt-3 mb-1.5">{d}</p>
              {list.map((m) => <MeetingRow key={m.id} m={m} mode="past" />)}
            </div>
          ))}
        </section>
      )}

      {tab === "cancelled" && (
        <section>
          {cancelled.length === 0 && <p className="text-2">No cancellations.</p>}
          {byDay(cancelled).map(([d, list]) => (
            <div key={d}>
              <p className="text-[11.5px] font-bold uppercase tracking-[0.08em] text-3 mt-3 mb-1.5">{d}</p>
              {list.map((m) => <MeetingRow key={m.id} m={m} mode="cancelled" />)}
            </div>
          ))}
        </section>
      )}

      {tab === "hours" && (
        <>
          {connected && (
            <div className="surface border rounded-2xl p-4 mb-5">
              <h3 className="font-bold text-[15px] mb-2">What the website offers now (next 14 days)</h3>
              <div className="grid grid-cols-7 gap-1.5 text-center">
                {preview.map((p) => {
                  const d = new Date(`${p.key}T00:00:00Z`);
                  return (
                    <div key={p.key} className={`rounded-lg py-1.5 text-[12px] ${p.n ? "bg-[#e7eefc] text-[#0033cc] dark:bg-[#1a2647] dark:text-[#9db4ff]" : "surface-3 text-3"}`}>
                      <span className="block">{new Intl.DateTimeFormat("en-AU", { timeZone: "UTC", weekday: "short" }).format(d)} {d.getUTCDate()}</span>
                      <b>{p.n ? `${p.n} times` : "none"}</b>
                    </div>
                  );
                })}
              </div>
              <p className="text-2 text-[12px] mt-1.5">Updates when you save below, and whenever your Google Calendar changes.</p>
            </div>
          )}
          <HoursEditor initial={rules} connected={connected} />
        </>
      )}

      {tab === "week" && <WeekTab />}
    </>
  );
}
