import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand } from "@/components/public/page-shell";
import { explorerData, indexableSuburbs } from "@/server/public/suburb-profiles";
import { publicFormKey } from "@/server/public/forms";
import { Explorer } from "@/components/public/suburb/explorer";

/**
 * Adelaide suburb explorer (owner, 2026-12-05): the map, a shortlist and "Find my
 * suburb" quiz, then an A–Z of every suburb guide we invite Google to index, so each one
 * is a link away. All figures come from the government sources on the guides.
 */

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Adelaide suburb explorer: house prices, schools and transport by suburb",
  description:
    "Explore Adelaide suburbs on a map coloured by median house price, train access, schools and renters. Find the suburb that fits, with official government data for every suburb.",
  alternates: { canonical: "/adelaide-suburbs" },
};

export default async function Page() {
  const [data, guides, formKey] = await Promise.all([explorerData(), indexableSuburbs(), publicFormKey().catch(() => null)]);
  const byLetter = new Map<string, typeof guides>();
  for (const g of guides) {
    const l = g.name[0].toUpperCase();
    byLetter.set(l, [...(byLetter.get(l) ?? []), g]);
  }

  return (
    <>
      <header className="sg-hero ex-hero">
        <div className="wrap">
          <h1>Adelaide suburb explorer</h1>
          <p className="sg-sub">Find the suburb that fits: prices, trains, schools and people for {data.items.length} metro suburbs, from official government data.</p>
        </div>
      </header>

      <Explorer w={data.w} h={data.h} geo={data.geo} items={data.items} formKey={formKey} />

      <section className="sec">
        <div className="wrap">
          <h2 className="display" style={{ fontSize: "1.6rem" }}>All suburb guides, A to Z</h2>
          <nav className="ex-az-jump" aria-label="Jump to letter">
            {[...byLetter.keys()].map((l) => <a key={l} href={`#az-${l}`}>{l}</a>)}
          </nav>
          <div className="ex-az">
            {[...byLetter.entries()].map(([l, list]) => (
              <div key={l} id={`az-${l}`}>
                <h3>{l}</h3>
                <ul>
                  {list.map((g) => (
                    <li key={g.slug}><Link href={`/adelaide-suburbs/${g.slug}`}>{g.name}</Link></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <CtaBand heading="Not sure which suburb?" headingEm="Ask Esi." label="Book a free consultation" href="/contact/book-a-meeting" />
    </>
  );
}
