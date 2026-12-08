"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * In-app Back (owner, 2026-12-08). A trail of the pages opened in this tab, kept in
 * sessionStorage, so "← Buyers" returns to the list with its filter and scroll position
 * instead of relying on the browser's arrows. Opening a main section from the menu
 * starts a fresh trail. Phone: swipe in from the left edge does the same as Back.
 */
type Step = { url: string; label: string; y: number };
const KEY = "crm-trail";

const read = (): Step[] => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as Step[];
  } catch {
    return [];
  }
};
const write = (t: Step[]) => sessionStorage.setItem(KEY, JSON.stringify(t.slice(-12)));

export function BackBar() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const router = useRouter();
  const [trail, setTrail] = React.useState<Step[]>([]);
  const url = search ? `${pathname}?${search}` : pathname;

  React.useEffect(() => {
    let t = read();
    const at = t.findIndex((s) => s.url === url);
    const top = pathname.split("/").filter(Boolean).length <= 1;
    let restore: number | null = null;
    if (at >= 0 && at < t.length - 1) {
      // Came back to an earlier step: drop what came after it and return to its spot.
      t = t.slice(0, at + 1);
      restore = t[at].y;
    } else if (at === t.length - 1 && at >= 0) {
      // Same page (refresh).
    } else if (t.length && t[t.length - 1].url.split("?")[0] === pathname) {
      // Same page, new filter: replace rather than stack.
      t[t.length - 1] = { url, label: t[t.length - 1].label, y: 0 };
    } else if (top) {
      t = [{ url, label: "", y: 0 }];
    } else {
      t.push({ url, label: "", y: 0 });
    }
    write(t);
    setTrail(t);
    if (restore != null) {
      const y = restore;
      setTimeout(() => window.scrollTo(0, y), 60);
    }
    // Name the step from the page's own heading once it has rendered.
    const name = setTimeout(() => {
      const h = document.querySelector("main h1")?.textContent?.trim();
      const cur = read();
      if (h && cur.length && cur[cur.length - 1].url === url) {
        cur[cur.length - 1].label = h.length > 32 ? h.slice(0, 31) + "…" : h;
        write(cur);
        setTrail(cur);
      }
    }, 250);
    return () => clearTimeout(name);
  }, [url, pathname]);

  // Remember the scroll position of the current step.
  React.useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const t = read();
        if (t.length && t[t.length - 1].url === url) {
          t[t.length - 1].y = window.scrollY;
          write(t);
        }
      });
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, [url]);

  const prev = trail.length > 1 ? trail[trail.length - 2] : null;
  const back = React.useCallback(() => {
    if (prev) router.push(prev.url, { scroll: false });
  }, [prev, router]);

  // Phone: swipe in from the left edge.
  React.useEffect(() => {
    let x = -1, y = 0;
    const start = (e: TouchEvent) => {
      const p = e.touches[0];
      x = p.clientX < 24 ? p.clientX : -1;
      y = p.clientY;
    };
    const end = (e: TouchEvent) => {
      if (x < 0) return;
      const p = e.changedTouches[0];
      if (p.clientX - x > 70 && Math.abs(p.clientY - y) < 60) back();
      x = -1;
    };
    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchend", end);
    };
  }, [back]);

  if (!prev) return null;
  const crumbs = trail.slice(-4);
  return (
    <nav aria-label="Back" className="mb-3 flex items-center gap-3 min-w-0">
      <button
        type="button"
        onClick={back}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#0033cc]/40 bg-white px-3 py-1.5 text-sm font-semibold text-[#0033cc] hover:bg-[#eef3ff]"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
        {prev.label || "Back"}
      </button>
      <ol className="hidden md:flex min-w-0 items-center gap-1 text-sm text-slate-500">
        {crumbs.map((s, i) => (
          <li key={s.url} className="flex min-w-0 items-center gap-1">
            {i > 0 && <span aria-hidden="true">›</span>}
            {i === crumbs.length - 1 ? (
              <span className="truncate font-semibold text-slate-900">{s.label || "This page"}</span>
            ) : (
              <button type="button" onClick={() => router.push(s.url, { scroll: false })} className="truncate text-[#0033cc] hover:underline">
                {s.label || "Page"}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
