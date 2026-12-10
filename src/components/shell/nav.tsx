"use client";

import { BackBar, PhoneBack } from "./back-bar";
import { FeatureAssist } from "@/components/assistant/feature-assist";
import { MobileTabBar, SEARCH_EVENT } from "@/components/mobile/tab-bar";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Home,
  ClipboardCheck,
  GitCompareArrows,
  ShieldCheck,
  ListTodo,
  BookOpen,
  Receipt,
  Settings,
  Search,
  Send,
  CalendarDays,
  Mic,
  FileText,
  Newspaper,
  TrendingUp,
  Globe,
  BarChart3,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeft,
  CornerDownLeft,
  Menu,
  X,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AssistantWidget } from "@/components/assistant/assistant-widget";

/**
 * Everything the shell renders arrives as props from the layout. A "use client"
 * component cannot open a database connection, and passing it down means the counts
 * are read once per request rather than once per widget.
 */
export type ShellData = {
  agencyName: string;
  userName: string;
  userRole: string;
  licence: string | null;
  counts: { approvals: number; confirms: number; merges: number; tasksOpen: number };
  searchItems: { label: string; sub: string; href: string }[];
};

/** Insights covers its sibling tabs (Reports, SEO), so it stays lit on them. */
const ALIASES: Record<string, string[]> = { "/insights": ["/reports", "/seo", "/audit"] };
function matches(pathname: string, href: string) {
  return [href, ...(ALIASES[href] ?? [])].some((h) => pathname === h || pathname.startsWith(h + "/"));
}

type Item = {
  href: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  badge?: number;
  badgeTone?: "queue" | "plain";
  /** Shown indented under the item above it. */
  sub?: boolean;
};

/**
 * Two groups: the five things used every day, always visible, and everything else under
 * Advanced. `collapsible` groups start closed unless the current page is inside them.
 */
function buildGroups(
  counts: ShellData["counts"],
): { label: string; collapsible?: boolean; items: Item[] }[] {
  return [
    {
      // The day's work, in the order a day runs (2026-11-19): what to do, who, what, when,
      // and what is waiting for a yes. Queues with a badge live up here, never hidden.
      label: "",
      items: [
        { href: "/dashboard", label: "Today", icon: LayoutDashboard },
        { href: "/contacts", label: "Contacts", icon: Users, badge: counts.confirms + counts.merges, badgeTone: "queue" },
        { href: "/properties", label: "Properties", icon: Home },
        { href: "/tasks", label: "Tasks", icon: ListTodo, badge: counts.tasksOpen, badgeTone: "plain" },
        { href: "/calendar", label: "Meetings", icon: CalendarDays },
        { href: "/matching", label: "Matching", icon: GitCompareArrows },
      ],
    },
    {
      label: "Tools",
      items: [
        // The owner's "building-check" skill as a feature (2026-11-11).
        { href: "/building-checks", label: "Building checks", icon: ClipboardCheck },
        { href: "/voice", label: "Voice notes", icon: Mic },
        { href: "/insights", label: "Insights", icon: BarChart3 },
      ],
    },
    {
      label: "More",
      collapsible: true,
      items: [
        { href: "/campaigns", label: "Campaigns", icon: Send },
        { href: "/proposals", label: "Proposals", icon: FileText },
        { href: "/content", label: "Content & social", icon: Newspaper },
        { href: "/website", label: "Website", icon: Globe },
        { href: "/costs", label: "AI cost & jobs", icon: Receipt },
        { href: "/settings", label: "Settings", icon: Settings },
        { href: "/settings/knowledge", label: "AI training", icon: BookOpen, sub: true },
      ],
    },
  ];
}

/* ------------------------------------------------------------- nav content */

function NavList({
  collapsed,
  onNavigate,
  counts,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
  counts: ShellData["counts"];
}) {
  const pathname = usePathname();
  const groups = buildGroups(counts);
  const isActive = (href: string) => matches(pathname, href);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);

  return (
    <nav className="flex-1 overflow-y-auto py-3 px-2">
      {groups.map((g) => {
        const containsActive = g.items.some((i) => isActive(i.href));
        const open = !g.collapsible || advancedOpen || containsActive;
        // Queue items waiting inside a closed group still show on its header.
        const waiting = g.items
          .filter((i) => i.badgeTone === "queue")
          .reduce((s, i) => s + (i.badge ?? 0), 0);
        return (
        <div key={g.label || "main"} className="mb-3.5">
          {g.collapsible && !collapsed && (
            <button
              type="button"
              onClick={() => setAdvancedOpen((o) => !o)}
              aria-expanded={open}
              className="w-full flex items-center gap-1.5 text-3 text-[12px] uppercase tracking-[0.09em] font-bold px-2 min-h-9 mb-0.5 rounded-md hover:surface-3"
            >
              <ChevronRight
                size={13}
                className={cn("transition-transform", open && "rotate-90")}
              />
              <span className="flex-1 text-left">{g.label}</span>
              {!open && waiting > 0 && (
                <span className="tabular text-[11px] rounded px-1.5 py-[1px] font-semibold normal-case tracking-normal bg-[#eda100]/18 text-[#8a5f00] dark:text-[#e8b64a]">
                  {waiting}
                </span>
              )}
            </button>
          )}
          {g.collapsible && collapsed && <div className="border-t mx-2 mb-2" />}
          {(open || collapsed) && g.items.map((item) => {
            // A parent stays unlit while one of its own sub-pages is open.
            const active = matches(pathname, item.href) && !g.items.some((o) => o.sub && o.href !== item.href && o.href.startsWith(item.href + "/") && matches(pathname, o.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                title={collapsed ? item.label : undefined}
                className={cn(
                  // min-h-9 keeps every row a comfortable tap target on a phone.
                  "flex items-center gap-3 rounded-md px-2.5 min-h-11 text-[15px] font-semibold mb-0.5 transition-colors",
                  collapsed && "justify-center",
                  // A page inside another (AI training sits in Settings): indented on a guide line.
                  item.sub && !collapsed && "ml-5 pl-3 min-h-9 text-[14px] rounded-l-none border-l-2 border-[var(--border)]",
                  active
                    ? "accent-soft font-medium text-[var(--accent)]"
                    : "text-2 hover:surface-3",
                )}
              >
                <Icon size={16} className="shrink-0" />
                {!collapsed && (
                  <>
                    <span className="truncate flex-1">{item.label}</span>
                    {item.badge ? (
                      <span
                        className={cn(
                          "tabular text-[11px] rounded px-1.5 py-[1px] font-semibold shrink-0",
                          item.badgeTone === "queue"
                            ? "bg-[#eda100]/18 text-[#8a5f00] dark:text-[#e8b64a]"
                            : "surface-3 text-3",
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </>
                )}
              </Link>
            );
          })}
        </div>
        );
      })}
    </nav>
  );
}

function UserFooter({ data }: { data: ShellData }) {
  return (
    <div className="border-t p-3 shrink-0">
      <div className="text-[12.5px] font-medium truncate">{data.userName}</div>
      <div className="text-3 text-[11.5px] truncate">
        {data.userRole} · {data.licence}
      </div>
    </div>
  );
}

/* ------------------------------------------------- sidebar (desktop, lg+) */

function DesktopSidebar({
  collapsed,
  onToggle,
  data,
}: {
  collapsed: boolean;
  onToggle: () => void;
  data: ShellData;
}) {
  return (
    <aside
      className={cn(
        "hidden lg:flex shrink-0 border-r surface-2 flex-col h-screen sticky top-0 transition-[width] duration-150 print:!hidden",
        collapsed ? "w-[60px]" : "w-[228px]",
      )}
    >
      <div className="px-3 h-14 flex items-center border-b shrink-0 gap-2">
        <Link href="/dashboard" className="flex items-center gap-2 min-w-0">
          <span className="h-6 w-6 rounded bg-[var(--accent)] text-white grid place-items-center text-[12px] font-bold shrink-0">
            O
          </span>
          {!collapsed && (
            <span className="font-semibold text-[14px] truncate">{data.agencyName}</span>
          )}
        </Link>
        {!collapsed && (
          <button
            onClick={onToggle}
            className="ml-auto text-3 hover:text-[var(--text)] transition-colors p-1"
            title="Collapse sidebar"
          >
            <PanelLeftClose size={15} />
          </button>
        )}
      </div>

      {collapsed && (
        <button
          onClick={onToggle}
          className="w-full grid place-items-center py-2 text-3 hover:text-[var(--text)]"
          title="Expand sidebar"
        >
          <PanelLeft size={15} />
        </button>
      )}

      <NavList collapsed={collapsed} counts={data.counts} />
      {!collapsed && <UserFooter data={data} />}
    </aside>
  );
}

/* ------------------------------------------ drawer (mobile and tablet) */

function MobileDrawer({
  open,
  onClose,
  data,
}: {
  open: boolean;
  data: ShellData;
  onClose: () => void;
}) {
  // Escape closes it, and the body must not scroll behind the overlay.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <>
      <div
        aria-hidden={!open}
        onClick={onClose}
        className={cn(
          "lg:hidden fixed inset-0 z-40 bg-black/40 transition-opacity duration-200",
          open ? "opacity-100" : "opacity-0 pointer-events-none",
        )}
      />
      <aside
        className={cn(
          "crm-m lg:hidden fixed inset-y-0 left-0 z-50 w-[264px] max-w-[85vw] surface-2 border-r print:hidden",
          "flex flex-col transition-transform duration-200 will-change-transform",
          open ? "translate-x-0" : "-translate-x-full",
        )}
        aria-hidden={!open}
      >
        <div className="px-3 h-14 flex items-center border-b shrink-0 gap-2">
          <Link
            href="/dashboard"
            onClick={onClose}
            className="flex items-center gap-2 min-w-0"
          >
            <span className="h-6 w-6 rounded bg-[var(--accent)] text-white grid place-items-center text-[12px] font-bold shrink-0">
              O
            </span>
            <span className="font-semibold text-[14px] truncate">{data.agencyName}</span>
          </Link>
          <button
            onClick={onClose}
            className="ml-auto text-3 hover:text-[var(--text)] p-2 -mr-1"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>
        <NavList collapsed={false} onNavigate={onClose} counts={data.counts} />
        <UserFooter data={data} />
      </aside>
    </>
  );
}

/* ---------------------------------------------------------- theme toggle */

function ThemeToggle() {
  const [dark, setDark] = React.useState(false);

  React.useEffect(() => {
    const stored = window.localStorage.getItem("ozi-theme");
    const isDark = stored
      ? stored === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    setDark(isDark);
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.setAttribute("data-theme", next ? "dark" : "light");
    window.localStorage.setItem("ozi-theme", next ? "dark" : "light");
  }

  return (
    <button
      onClick={toggle}
      className="text-3 hover:text-[var(--text)] transition-colors p-2 rounded-md hover:surface-3"
      title={dark ? "Switch to light" : "Switch to dark"}
      aria-label="Toggle theme"
    >
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

/* -------------------------------------------------------- command palette */

type Cmd = { label: string; sub: string; href: string };

/** Nav destinations, plus the contacts and listings the layout looked up. */
function useCommands(data: ShellData): Cmd[] {
  return React.useMemo(() => {
    const nav = buildGroups(data.counts).flatMap((g) =>
      g.items.map((i) => ({ label: i.label, sub: g.label || "Main", href: i.href })),
    );
    return [...nav, ...data.searchItems];
  }, [data]);
}

function CommandPalette({
  open,
  onClose,
  data,
}: {
  open: boolean;
  onClose: () => void;
  data: ShellData;
}) {
  const router = useRouter();
  const commands = useCommands(data);
  const [q, setQ] = React.useState("");
  const [sel, setSel] = React.useState(0);

  const results = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return commands.slice(0, 9);
    return commands
      .filter(
        (c) =>
          c.label.toLowerCase().includes(needle) ||
          c.sub.toLowerCase().includes(needle),
      )
      .slice(0, 9);
  }, [q, commands]);

  React.useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  React.useEffect(() => setSel(0), [q]);

  if (!open) return null;

  function go(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/35 backdrop-blur-[2px] flex items-start justify-center pt-[10vh] sm:pt-[14vh] px-3"
      onClick={onClose}
    >
      <div
        className="crm-m surface-2 border rounded-xl w-full max-w-[520px] shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b">
          <Search size={15} className="text-3 shrink-0" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSel((s) => Math.min(s + 1, results.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSel((s) => Math.max(s - 1, 0));
              } else if (e.key === "Enter" && results[sel]) {
                e.preventDefault();
                go(results[sel].href);
              } else if (e.key === "Escape") {
                onClose();
              }
            }}
            placeholder="Jump to a page, contact or listing…"
            className="bg-transparent outline-none text-[16px] sm:text-[14px] w-full placeholder:text-[var(--text-3)]"
          />
          <kbd className="hidden sm:inline text-[10.5px] text-3 border rounded px-1.5 py-[2px] shrink-0">
            Esc
          </kbd>
        </div>

        <div className="max-h-[320px] overflow-y-auto py-1.5">
          {results.length === 0 && (
            <div className="px-3.5 py-6 text-center text-3 text-[13px]">
              Nothing matches “{q}”.
            </div>
          )}
          {results.map((r, i) => (
            <button
              key={r.href + r.label}
              onMouseEnter={() => setSel(i)}
              onClick={() => go(r.href)}
              className={cn(
                "w-full text-left px-3.5 py-2.5 flex items-center gap-3",
                i === sel ? "accent-soft" : "hover:surface-3",
              )}
            >
              <span className="text-[13px] truncate flex-1">{r.label}</span>
              <span className="text-3 text-[11.5px] shrink-0 hidden sm:inline">
                {r.sub}
              </span>
              {i === sel && <CornerDownLeft size={12} className="text-3 shrink-0" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- top bar */

function TopBar({
  onOpenMenu,
  data,
  signOut,
}: {
  onOpenMenu: () => void;
  data: ShellData;
  signOut: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    const onSearch = () => setOpen(true);
    window.addEventListener(SEARCH_EVENT, onSearch);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(SEARCH_EVENT, onSearch);
    };
  }, []);

  return (
    <>
      <header className="h-14 border-b surface-2 flex items-center gap-2 sm:gap-4 px-3 sm:px-5 sticky top-0 z-30 print:hidden">
        <React.Suspense fallback={null}><PhoneBack /></React.Suspense>
        <button
          onClick={onOpenMenu}
          className="lg:hidden text-2 hover:text-[var(--text)] p-2 -ml-1 rounded-md hover:surface-3 shrink-0"
          aria-label="Open menu"
        >
          <Menu size={20} />
        </button>

        <button
          onClick={() => setOpen(true)}
          className="flex items-center gap-2 surface-3 border rounded-md px-2.5 h-9 flex-1 min-w-0 max-w-md text-left hover:border-[var(--line-strong)] transition-colors"
          aria-label="Search"
        >
          <Search size={15} className="text-3 shrink-0" />
          <span className="text-[13px] text-3 flex-1 truncate hidden sm:inline">
            Search contacts, properties, listings…
          </span>
          <span className="text-[13px] text-3 flex-1 truncate sm:hidden">Search…</span>
          <kbd className="hidden md:inline text-[10.5px] text-3 border rounded px-1 py-[1px] shrink-0">
            Ctrl K
          </kbd>
        </button>

        <div className="ml-auto flex items-center gap-0.5 sm:gap-1.5 shrink-0">
          {/* It is still a prototype - no auth, inert write buttons - but the data is
              real now, and a label claiming otherwise is just wrong. */}
          <span className="text-3 text-[11.5px] hidden xl:inline mr-1.5">
            Prototype · live data
          </span>
          <ThemeToggle />
          {signOut}
          <span
            title={data.userName}
            className="h-8 w-8 rounded-full surface-3 border grid place-items-center text-[11px] font-semibold ml-0.5 shrink-0"
          >
            {data.userName
              .split(/\s+/)
              .filter(Boolean)
              .slice(0, 2)
              .map((w) => w[0]!.toUpperCase())
              .join("") || "?"}
          </span>
        </div>
      </header>

      <CommandPalette open={open} onClose={() => setOpen(false)} data={data} />
    </>
  );
}

/* ----------------------------------------------------------------- shell */

export function ConsoleShell({
  children,
  data,
  signOut,
}: {
  children: React.ReactNode;
  data: ShellData;
  /** Rendered on the server, because signing out clears a signed cookie. */
  signOut: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const pathname = usePathname();

  // Enter never sends or submits (owner, 2026-12-09): in a one-line box inside a form it
  // does nothing, so a form only goes when its button is pressed. Text areas keep Enter as
  // a new line, and search boxes still use Enter to pick a result (their own handlers).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (!(t instanceof HTMLInputElement) || !t.form) return;
      if (["checkbox", "radio", "submit", "button", "file"].includes(t.type)) return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // Navigating from inside the drawer should leave it closed on the new page.
  React.useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <div className="flex min-h-screen">
      <DesktopSidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} data={data} />
      <MobileDrawer open={menuOpen} onClose={() => setMenuOpen(false)} data={data} />
      <div className="flex-1 min-w-0 flex flex-col">
        <TopBar onOpenMenu={() => setMenuOpen(true)} data={data} signOut={signOut} />
        {/* Bottom padding clears the tab bar and Ask AI (phone) and Ask AI (computer), so the last row is never hidden. */}
        <main className="flex-1 px-4 pt-4 pb-44 sm:px-6 sm:pt-6 lg:pb-28 w-full max-w-[1500px] min-w-0">
          <React.Suspense fallback={null}><BackBar /></React.Suspense>
          <FeatureAssist />
          {children}
        </main>
      </div>
      <MobileTabBar />
      <AssistantWidget />
    </div>
  );
}
