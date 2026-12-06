"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Quiz, type QuizSuburb } from "./explorer";

/** Type a suburb, pick it, land on its guide. */
export function SuburbSearch({ list }: { list: { slug: string; name: string }[] }) {
  const [q, setQ] = React.useState("");
  const router = useRouter();
  const t = q.trim().toLowerCase();
  const hits = t.length > 1 ? list.filter((s) => s.name.toLowerCase().startsWith(t)).slice(0, 6) : [];
  return (
    <div className="ex-search sp-search">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) router.push(`/adelaide-suburbs/${hits[0].slug}`); }}
        placeholder="🔍  Search a suburb, e.g. Prospect"
        aria-label="Search a suburb"
      />
      {hits.length > 0 && (
        <ul>
          {hits.map((s) => (
            <li key={s.slug}>
              <button type="button" onClick={() => router.push(`/adelaide-suburbs/${s.slug}`)}>{s.name}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The quiz inline on the buyer's agent page: results go straight into the brief form. */
export function InlineQuiz({ items }: { items: QuizSuburb[] }) {
  return (
    <div className="sp-quiz">
      <Quiz
        items={items}
        inline
        cta={(r) => ({
          label: "Let Esi find a home in these →",
          sub: "Your suburbs go into the brief below",
          href: `/buyer-agent-adelaide?suburb=${encodeURIComponent(r.map((s) => s.name).join(", "))}#enquire`,
        })}
      />
    </div>
  );
}
