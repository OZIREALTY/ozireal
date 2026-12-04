"use client";

import * as React from "react";

/**
 * Suburb guide section tabs (owner, 2026-12-05): hover state, and the tab for the
 * section being read is highlighted and kept in view as the page scrolls.
 */
export function SuburbTabs({ tabs }: { tabs: { id: string; label: string }[] }) {
  const [on, setOn] = React.useState(tabs[0]?.id);
  const bar = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const els = tabs.map((t) => document.getElementById(t.id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver(
      (es) => {
        const vis = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setOn(vis.target.id);
      },
      { rootMargin: "-150px 0px -55% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [tabs]);
  React.useEffect(() => {
    bar.current?.querySelector<HTMLElement>(`[data-id="${on}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [on]);
  return (
    <nav className="sg-tabs" aria-label="On this page">
      <div className="wrap" ref={bar}>
        {tabs.map((t) => (
          <a key={t.id} href={`#${t.id}`} data-id={t.id} aria-current={on === t.id ? "true" : undefined} className={on === t.id ? "on" : undefined} onClick={() => setOn(t.id)}>
            {t.label}
          </a>
        ))}
      </div>
    </nav>
  );
}
