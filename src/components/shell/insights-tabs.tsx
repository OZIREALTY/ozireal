"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, FileSpreadsheet, Mail, ScrollText, Share2, TrendingUp } from "lucide-react";

/**
 * Insights holds three different features under one menu item (2026-11-11). Each keeps
 * its own address and its own job; the tabs say what each is for so they never blur.
 */
const TABS = [
  { href: "/insights", label: "Performance", note: "How the business is doing", icon: BarChart3 },
  { href: "/reports", label: "Reports", note: "Activity counts and exports", icon: FileSpreadsheet },
  { href: "/campaigns/insights", label: "Email", note: "Opens, clicks and replies", icon: Mail },
  { href: "/seo", label: "SEO", note: "Website search health", icon: TrendingUp },
  { href: "/insights/social", label: "Social", note: "Best times, reach, site visits", icon: Share2 },
  { href: "/audit", label: "Action log", note: "Who did what, and when", icon: ScrollText },
] as const;

export const INSIGHTS_PATHS = TABS.map((t) => t.href);

export function InsightsTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Insights" className="mb-5 -mt-1 overflow-x-auto">
      <div className="grid grid-cols-6 gap-2 min-w-[840px]">
        {TABS.map((t) => {
          // "/insights" must not light up on its own sub-page "/insights/social".
          const on = pathname === t.href || (t.href !== "/insights" && pathname.startsWith(t.href + "/"));
          const Icon = t.icon;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={`rounded-xl px-3 py-2.5 flex items-center gap-2.5 transition-colors ${
                on ? "border-2 border-[var(--accent)] bg-[var(--accent)]/[0.06]" : "border surface-2 hover:surface-3"
              }`}
            >
              <Icon size={18} className={on ? "text-[var(--accent)] shrink-0" : "text-2 shrink-0"} />
              <span className="min-w-0">
                <span className={`block text-[13.5px] font-semibold ${on ? "text-[var(--accent)]" : ""}`}>{t.label}</span>
                <span className="block text-[11.5px] text-2 truncate">{t.note}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
