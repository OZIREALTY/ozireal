import Link from "next/link";
import { firstWaitingHref } from "@/server/queries/waiting";
import {
  Users,
  Home,
  GitCompareArrows,
  ListTodo,
  Mail,
  Newspaper,
  ShieldCheck,
  ArrowRight,
  Plus,
  Sparkles,
  Video,
} from "lucide-react";
import { getAgency, getHomeCounts, getHomeExtraCounts } from "@/server/queries";
import { AskButton } from "@/components/assistant/ask-button";
import { MobileToday } from "@/components/mobile/today";
import { getToday } from "@/server/queries/today";
import { gmailCheckCounts } from "@/server/queries/gmail-contacts";
import { meetingCounts } from "@/server/queries/meetings";
import { getInboxSuggestions } from "@/server/queries/inbox";
import { InboxSuggestions } from "@/components/dashboard/inbox-suggestions";

/**
 * The home screen: four doors, and nothing else to read.
 *
 * Each tile is one area with its own colour, a single big number, the two or three facts
 * that decide whether to go in, and one quick action that opens the assistant with the
 * request already started. The detailed view (charts, funnels, feeds) is at /insights.
 *
 * The line above the tiles appears only when approvals or confirmations are waiting.
 * Rules 1 and 5 stop every AI draft and proposed change for a person, and a queue nobody
 * sees is where the assistant's work silently stalls.
 */

type Stat = { text: string; href?: string; warn?: boolean };

function Tile({
  href,
  icon: Icon,
  color,
  title,
  blurb,
  big,
  bigLabel,
  stats,
  action,
}: {
  href: string;
  icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
  color: string;
  title: string;
  blurb: string;
  big: number;
  bigLabel: string;
  stats: Stat[];
  /** href: a plain link (Emails, Blog); otherwise the action opens the assistant. */
  action: { label: string; prefill?: string; send?: string; icon?: "plus" | "spark"; href?: string };
}) {
  const tint = (pct: number) => `color-mix(in oklab, ${color} ${pct}%, transparent)`;

  return (
    <div
      className="group relative rounded-2xl border p-4 flex flex-col min-h-[172px] overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg"
      style={{
        background: `linear-gradient(150deg, ${tint(11)} 0%, var(--surface-2) 58%)`,
        borderColor: tint(28),
      }}
    >
      {/* The whole tile opens its page; the links and the action sit above this layer. */}
      <Link href={href} className="absolute inset-0 rounded-2xl" aria-label={`Open ${title}`} />

      {/* A large, faint mark in the corner: identity at a glance, without noise. */}
      <Icon
        size={96}
        strokeWidth={1.25}
        className="absolute -right-4 -bottom-6 pointer-events-none opacity-[0.07] transition-transform duration-300 group-hover:scale-105"
      />

      <div className="relative pointer-events-none flex items-center gap-2.5 sm:gap-3">
        <span
          className="h-11 w-11 sm:h-10 sm:w-10 rounded-xl sm:rounded-lg grid place-items-center shrink-0 text-white shadow-sm"
          style={{ background: color }}
        >
          <Icon size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[19px] sm:text-[16px] font-bold leading-tight">{title}</h2>
          <p className="text-2 text-[15px] sm:text-[12px] mt-0.5 leading-snug">{blurb}</p>
        </div>
        <ArrowRight
          size={16}
          className="text-3 shrink-0 transition-transform group-hover:translate-x-1"
          style={{ color }}
        />
      </div>

      <div className="relative pointer-events-none mt-3 flex items-baseline gap-1.5 sm:gap-2">
        <span className="text-[34px] font-extrabold tabular leading-none tracking-[-0.02em]">
          {big}
        </span>
        <span className="text-2 text-[16px] sm:text-[13px]">{bigLabel}</span>
      </div>

      <div className="relative pointer-events-none mt-auto pt-3 flex items-end justify-between gap-2 flex-wrap">
        <div className="flex flex-wrap gap-1.5 pointer-events-none">
          {stats.map((s, i) =>
            s.href ? (
              <Link
                key={s.text}
                href={s.href}
                className={`pointer-events-auto relative z-10 text-[14.5px] sm:text-[11.5px] rounded-full px-3 sm:px-2 py-1.5 sm:py-0.5 border hover:underline underline-offset-2`}
                style={
                  s.warn
                    ? { color: "#b02f2f", borderColor: "rgba(208,59,59,.4)", background: "rgba(208,59,59,.07)" }
                    : { borderColor: tint(30), background: "var(--surface-2)" }
                }
              >
                {s.text}
              </Link>
            ) : (
              <span
                key={s.text}
                className={`text-[11.5px] rounded-full px-2 py-0.5 border ${i > 0 ? "hidden sm:inline-block" : ""}`}
                style={
                  s.warn
                    ? { color: "#b02f2f", borderColor: "rgba(208,59,59,.4)", background: "rgba(208,59,59,.07)" }
                    : { borderColor: tint(30), background: "var(--surface-2)" }
                }
              >
                {s.text}
              </span>
            ),
          )}
        </div>

{action.href ? (
          <Link href={action.href} className="relative z-10 pointer-events-auto inline-flex items-center justify-center gap-1.5 rounded-xl sm:rounded-md px-4 sm:px-2.5 min-h-[52px] sm:min-h-8 w-full sm:w-auto text-[16px] sm:text-[12px] font-bold sm:font-medium text-white shadow-sm transition-opacity hover:opacity-90" style={{ background: color }}>
            <Plus size={14} />
            {action.label}
          </Link>
        ) : (
                <AskButton
          prefill={action.prefill}
          send={action.send}
          className="relative z-10 pointer-events-auto inline-flex items-center justify-center gap-1.5 rounded-xl sm:rounded-md px-4 sm:px-2.5 min-h-[52px] sm:min-h-8 w-full sm:w-auto text-[16px] sm:text-[12px] font-bold sm:font-medium text-white shadow-sm transition-opacity hover:opacity-90"
          style={{ background: color }}
        >
          {action.icon === "spark" ? <Sparkles size={13} /> : <Plus size={14} />}
          {action.label}
        </AskButton>
        )}
      </div>
    </div>
  );
}

export default async function DashboardPage() {
  const [agency, c, todayData, waitingHref, gmail] = await Promise.all([
    getAgency(),
    getHomeCounts(),
    getToday(),
    firstWaitingHref(),
    gmailCheckCounts().catch(() => ({ new: 0, duplicate: 0, extra: 0 })),
  ]);
  const inbox = await getInboxSuggestions().catch(() => null);
  const mc = await meetingCounts().catch(() => ({ week: 0, outcome: 0 }));
  const x = await getHomeExtraCounts().catch(() => ({ sent7: 0, replies7: 0, waiting: 0, live: 0, drafts: 0, scheduled: 0 }));
  const gmailOpen = gmail.new + gmail.duplicate + gmail.extra;
  const firstName = agency.user.name.split(" ")[0];
  const waiting = c.approvals + c.confirms;

  const now = new Date();
  const hour = Number(
    new Intl.DateTimeFormat("en-AU", { hour: "numeric", hour12: false, timeZone: "Australia/Adelaide" }).format(now),
  );
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Australia/Adelaide",
  }).format(now);

  return (
    <>
    <MobileToday data={todayData} firstName={firstName} />
    {inbox && (
      <InboxSuggestions items={inbox.items} total={inbox.total} lastAt={inbox.last?.at ?? null} lastError={inbox.last?.error ?? null} />
    )}
    {gmailOpen > 0 && (
      /* Gmail contacts check (2026-11-27): shown after a check finds something to review. */
      <Link href="/contacts/gmail-check" className="max-w-[1120px] mt-4 flex items-center gap-3 surface-2 border rounded-2xl px-4 py-3 hover:border-[var(--accent)]">
        <span className="text-[24px]" aria-hidden>👥</span>
        <span className="min-w-0 flex-1">
          <b className="block text-[15px]">Gmail contacts check</b>
          <span className="text-2 text-[13.5px]">
            {[gmail.new && `${gmail.new} not in the CRM`, gmail.duplicate && `${gmail.duplicate} possible duplicate${gmail.duplicate === 1 ? "" : "s"}`, gmail.extra && `${gmail.extra} with extra details`].filter(Boolean).join(" · ")}
          </span>
        </span>
        <span className="rounded-[10px] bg-[var(--accent)] text-white px-3.5 min-h-9 inline-flex items-center text-[13.5px] font-bold">Review</span>
      </Link>
    )}
    <div className="max-w-[1120px] mt-6 lg:mt-10 pt-6 border-t pb-4">
      <div className="flex items-end justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="text-[13px] font-bold tracking-[0.08em] uppercase text-2" title={`${greeting} · ${today}`}>The business at a glance</h2>
        </div>
        <AskButton
          send="What needs my attention today?"
          className="inline-flex items-center gap-1.5 rounded-full border px-3 min-h-8 text-[12.5px] font-medium surface-2 hover:surface-3 transition-colors"
        >
          <Sparkles size={14} className="text-[var(--accent)]" />
          <span className="sm:hidden">What&apos;s on today?</span>
          <span className="hidden sm:inline">What needs my attention today?</span>
        </AskButton>
      </div>

      {waiting > 0 && (
        <Link
          href={c.approvals > 0 ? (waitingHref ?? "/campaigns") : "/contacts?role=ai"}
          className="flex items-center gap-3 rounded-xl border border-[#eda100]/50 bg-[#eda100]/8 px-3.5 py-2.5 mb-3 hover:bg-[#eda100]/14 transition-colors"
        >
          <ShieldCheck size={18} className="text-[#8a5f00] dark:text-[#e8b64a] shrink-0" />
          <span className="text-[14px]">
            <b>{waiting}</b> {waiting === 1 ? "item is" : "items are"} waiting for your OK
            {c.approvals > 0 && c.confirms > 0
              ? ` (${c.approvals} to send, ${c.confirms} to confirm)`
              : c.approvals > 0
                ? " before sending"
                : " before it changes a record"}
            .
          </span>
          <ArrowRight size={16} className="ml-auto text-3 shrink-0" />
        </Link>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4">
        <Tile
          href="/contacts"
          icon={Users}
          color="var(--accent)"
          title="My contacts"
          blurb="Buyers, sellers, landlords, tenants and agents"
          big={c.contacts}
          bigLabel={c.contacts === 1 ? "person" : "people"}
          stats={[
            c.followupsDue > 0
              ? { text: `${c.followupsDue} follow-up${c.followupsDue === 1 ? "" : "s"} due`, href: "/contacts", warn: true }
              : { text: "No follow-ups due" },
            { text: `${c.withPrefs} with preferences` },
          ]}
          action={{ label: "Add contact", prefill: "Add a new contact: " }}
        />
        <Tile
          href="/properties"
          icon={Home}
          color="#0f9d7a"
          title="My properties"
          blurb="Everything you manage, listed or not"
          big={c.properties}
          bigLabel={c.properties === 1 ? "property" : "properties"}
          stats={[
            { text: `${c.listed} on the website`, href: "/properties?status=website" },
            { text: `${c.offMarket} off market`, href: "/properties?status=off_market" },
            // Listings merged into Properties (2026-11-11); Board is the old listings view.
            { text: "Board", href: "/properties?view=board" },
          ]}
          action={{ label: "Add property", prefill: "Add a new property: " }}
        />
        <Tile
          href="/calendar"
          icon={Video}
          color="#1a73e8"
          title="My meetings"
          blurb="Website bookings and invites"
          big={mc.week}
          bigLabel="this week"
          stats={[
            mc.outcome > 0
              ? { text: `${mc.outcome} need${mc.outcome === 1 ? "s" : ""} an outcome`, href: "/calendar?tab=past", warn: true }
              : { text: "Outcomes up to date" },
            { text: "Open hours", href: "/calendar?tab=hours" },
          ]}
          action={{ label: "New meeting", href: "/calendar" }}
        />
        <Tile
          href="/matching"
          icon={GitCompareArrows}
          color="#7a4fd6"
          title="Matching"
          blurb="The right buyer for each listing, with a reason"
          big={c.matches}
          bigLabel={c.matches === 1 ? "match found" : "matches found"}
          stats={[
            { text: `${c.liveListings} propert${c.liveListings === 1 ? "y" : "ies"} to match` },
            { text: `${c.withPrefs} buyer${c.withPrefs === 1 ? "" : "s"} to match` },
          ]}
          action={{ label: "Run matching", send: "Run matching for my newest property", icon: "spark" }}
        />
        <Tile
          href="/tasks"
          icon={ListTodo}
          color="#d9822b"
          title="My tasks"
          blurb="Calls, follow-ups and jobs to get done"
          big={c.tasksOpen}
          bigLabel="open"
          stats={[
            c.tasksOverdue > 0
              ? { text: `${c.tasksOverdue} overdue`, href: "/tasks", warn: true }
              : { text: c.tasksOpen === 0 ? "All clear" : "Nothing overdue" },
          ]}
          action={{ label: "Add task", prefill: "Add a task: " }}
        />
        <Tile
          href="/campaigns?new=1"
          icon={Mail}
          color="#0b6fc7"
          title="Emails"
          blurb="Emails to your clients, and who got back to you"
          big={x.sent7}
          bigLabel="sent in the last 7 days"
          stats={[
            x.waiting > 0
              ? { text: `${x.waiting} waiting for your OK`, href: "/approvals", warn: true }
              : { text: `${x.replies7} repl${x.replies7 === 1 ? "y" : "ies"}`, href: "/campaigns/insights?range=7" },
            { text: "Insights", href: "/campaigns/insights?range=7" },
          ]}
          action={{ label: "New email", href: "/campaigns?new=1" }}
        />
        <Tile
          href="/seo/blog"
          icon={Newspaper}
          color="#c2185b"
          title="Blog"
          blurb="Posts on your website, and how they do in Google"
          big={x.live}
          bigLabel={x.live === 1 ? "post live" : "posts live"}
          stats={[
            { text: `${x.drafts} draft${x.drafts === 1 ? "" : "s"}`, href: "/seo/blog" },
            ...(x.scheduled ? [{ text: `${x.scheduled} scheduled`, href: "/seo/blog" }] : []),
          ]}
          action={{ label: "New post", href: "/seo/blog?new=1" }}
        />
      </div>
    </div>
    </>
  );
}
