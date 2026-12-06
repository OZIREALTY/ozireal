import Image from "next/image";
import Link from "next/link";
import { indexableSuburbs, quizSuburbs, suburbProfile } from "@/server/public/suburb-profiles";
import { SuburbSearch, InlineQuiz } from "./promos-client";

/**
 * Suburb sections on other pages (owner, 2026-12-06, approved preview): the homepage
 * teaser, the buyer's agent quiz, and the strategy page's suburb cards. All read the
 * same government data as the guides, through the public read layer.
 */
const POPULAR = ["prospect", "norwood", "glenelg", "westbourne-park", "mawson-lakes"];
const money = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2).replace(/0$/, "")}M` : `$${Math.round(n / 1000)}k`);

export async function HomeSuburbs() {
  const all = await indexableSuburbs().catch(() => []);
  if (!all.length) return null;
  const list = all.map(({ slug, name }) => ({ slug, name }));
  const pop = POPULAR.map((s) => list.find((x) => x.slug === s)).filter((x): x is { slug: string; name: string } => !!x);
  return (
    <section className="sec sp-home" id="suburbs">
      <div className="wrap">
        <p className="eyebrow">Suburb guides</p>
        <h2 className="display">
          Explore Adelaide, <em>suburb by suburb</em>
        </h2>
        <p className="sp-sub">Prices, people, schools and trains for {list.length} suburbs, from government data.</p>
        <div className="sp-grid">
          <Link href="/adelaide-suburbs" className="sp-map">
            <Image src="/images/suburbs/adelaide-suburb-map.webp" alt="Map of Adelaide suburbs coloured by median house price" fill sizes="(max-width: 900px) 100vw, 560px" />
            <span className="sp-map-pill">🗺 Open the suburb map →</span>
            <span className="sp-map-attr">© OpenStreetMap · SA Government</span>
          </Link>
          <div>
            <SuburbSearch list={list} />
            <div className="sp-pop">
              {pop.map((s) => (
                <Link key={s.slug} href={`/adelaide-suburbs/${s.slug}`}>{s.name}</Link>
              ))}
            </div>
            <Link href="/adelaide-suburbs?quiz=1" className="ex-way ex-way--p">
              <span className="ex-way-ic">✨</span>
              <span className="ex-way-t"><b>Find my suburb</b><span>4 quick questions, your top 3 matches</span><em>⏱ 30 seconds</em></span>
              <span className="ex-way-go">›</span>
            </Link>
            <div className="sp-stats">
              <div><b>{list.length}</b>suburb guides</div>
              <div><b>Every quarter</b>prices updated</div>
              <div><b>Gov</b>data only</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export async function BuyerSuburbQuiz() {
  const items = await quizSuburbs().catch(() => []);
  if (!items.length) return null;
  return (
    <section className="sec sp-buy" id="where-to-buy">
      <div className="wrap sp-buy-in">
        <div>
          <p className="eyebrow">Find my suburb</p>
          <h2 className="display">
            Not sure <em>where to buy?</em>
          </h2>
          <p className="sp-sub">
            Answer 4 questions and see the suburbs that fit your budget, from Valuer-General
            sales. Then let Esi find the home.
          </p>
        </div>
        <InlineQuiz items={items} />
      </div>
    </section>
  );
}

const CARDS = ["prospect", "norwood", "mawson-lakes", "glenelg"];

export async function StrategySuburbCards() {
  const rows = (await Promise.all(CARDS.map((s) => suburbProfile(s).catch(() => null)))).filter((r) => r != null);
  if (!rows.length) return null;
  return (
    <section className="sec sp-str" id="suburb-data">
      <div className="wrap">
        <p className="eyebrow">Suburb data</p>
        <h2 className="display">
          Know the suburb <em>before you decide</em>
        </h2>
        <p className="sp-sub">Every strategy starts with the numbers. Four suburbs people ask us about most:</p>
        <div className="sp-cards">
          {rows.map((r) => {
            const p = r.data.price, ok = !!p?.median && (p.sales ?? 0) >= 5;
            return (
              <Link key={r.slug} href={`/adelaide-suburbs/${r.slug}`} className="sp-card">
                <b>{r.name}</b>
                <small>{r.data.gpoKm} km to the city</small>
                <div className="sp-kv"><span>Median house</span><b>{ok ? money(p!.median!) : "—"}</b></div>
                <div className="sp-kv"><span>Sales, 12 months</span><b>{ok ? p!.sales : "—"}</b></div>
                <div className="sp-kv"><span>Renting</span><b>{r.data.census?.renting != null ? `${r.data.census.renting}%` : "—"}</b></div>
                <span className="sp-go">Suburb guide →</span>
              </Link>
            );
          })}
        </div>
        <p className="sp-src">🏛️ Valuer-General of South Australia and ABS 2021 Census (CC BY 4.0).</p>
        <div className="sp-btns">
          <button type="button" className="btn" data-goal="suburb">Get a free Suburb Insight Report</button>
          <Link href="/adelaide-suburbs" className="btn btn--ghost">Explore all suburbs</Link>
        </div>
      </div>
    </section>
  );
}
