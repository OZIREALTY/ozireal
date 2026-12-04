import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CtaBand } from "@/components/public/page-shell";
import { ListingCard } from "@/components/public/listing-card";
import { toCard } from "@/components/public/listing-cards";
import { listingsInSuburb } from "@/server/public/listings";
import { suburbProfile, suburbShapes } from "@/server/public/suburb-profiles";
import { newHomesNear } from "@/server/public/new-homes-nearby";
import { publicFormKey } from "@/server/public/forms";
import { SuburbMap } from "@/components/public/suburb/suburb-map";
import { SuburbBar } from "@/components/public/suburb/suburb-bar";
import { AGENCY } from "@/components/public/agency";

/**
 * Suburb guide (owner, 2026-12-05, approved preview). Built from government open data
 * only, each block naming its source and date: SA Government boundaries, the
 * Valuer-General's quarterly median house sales, the ABS 2021 Census, SA Department for
 * Education school sites and Adelaide Metro timetable data. Nothing is estimated; a
 * block whose source has nothing for this suburb is left out.
 *
 * Our own listings show only when there are some. Nearby New Homes projects come through
 * the detachable connector (src/config/features.ts). Service hooks sit under the data
 * they answer; at most one per section.
 */

export const revalidate = 3600;

const money = (n: number) => `$${n.toLocaleString("en-AU")}`;
const SRC = {
  vg: "Valuer-General of South Australia (data.sa.gov.au, CC BY 4.0)",
  abs: "Australian Bureau of Statistics, 2021 Census (CC BY 4.0)",
  edu: "SA Department for Education, school sites 2023 (CC BY 4.0)",
  metro: "Adelaide Metro timetable data, December 2026 (CC BY 4.0)",
  map: "Suburb boundaries: Government of South Australia (CC BY 4.0)",
};

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await suburbProfile((await params).slug);
  if (!p) return {};
  const d = p.data;
  const bits = [d.price?.median && (d.price.sales ?? 0) >= 5 ? `median house sale ${money(d.price.median)}` : null, d.census ? `${d.census.population.toLocaleString("en-AU")} residents` : null, `${d.gpoKm} km from the city`].filter(Boolean);
  return {
    title: `${p.name} SA ${p.postcode} suburb guide: house prices, schools and transport`,
    description: `${p.name} suburb guide: ${bits.join(", ")}. Schools, public transport and neighbouring suburbs, from official government data.`,
    alternates: { canonical: `/suburbs/${p.slug}` },
    robots: p.indexable ? undefined : { index: false, follow: true },
  };
}

function Hook({ icon, title, sub, href, tone = "or" }: { icon: string; title: string; sub: string; href: string; tone?: "or" | "blue" | "green" }) {
  return (
    <Link className={`sg-hook sg-hook--${tone}`} href={href}>
      <span className="sg-hook-ic" aria-hidden="true">{icon}</span>
      <span className="sg-hook-t">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      <span className="sg-hook-ar" aria-hidden="true">→</span>
    </Link>
  );
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const p = await suburbProfile((await params).slug);
  if (!p) notFound();
  const d = p.data;
  const name = p.name;
  const q = encodeURIComponent(name);

  const [shapes, listings, projects, formKey] = await Promise.all([
    suburbShapes(d.neighbours),
    listingsInSuburb(name).catch(() => []),
    newHomesNear({ name, lat: d.lat, lng: d.lng }).catch(() => []),
    publicFormKey().catch(() => null),
  ]);
  const cards = listings.map(toCard);
  const onMarket = cards.filter((l) => l.tag !== "Sold" && l.tag !== "Leased");
  const settled = cards.filter((l) => l.tag === "Sold" || l.tag === "Leased");

  const priceOk = !!d.price?.median && (d.price.sales ?? 0) >= 5;
  const c = d.census;
  const change = priceOk && d.price!.prevMedian ? (d.price!.median! - d.price!.prevMedian) / d.price!.prevMedian : null;
  const changeWord = change === null ? null : Math.abs(change) < 0.02 ? "about the same as" : change > 0 ? `up ${Math.round(change * 100)}% on` : `down ${Math.round(-change * 100)}% on`;
  const train = d.transport.find((t) => t.mode === "Train");
  const tram = d.transport.find((t) => t.mode === "Tram");
  const bus = d.transport.find((t) => t.mode === "Bus");

  // A unique opening paragraph, written from this suburb's own figures.
  const intro = [
    `${name} is ${d.gpoKm} km from the Adelaide CBD${d.price?.council ? `, in the ${d.price.council} area` : ""}.`,
    c ? `At the 2021 Census it was home to ${c.population.toLocaleString("en-AU")} people${c.medianAge ? `, with a median age of ${c.medianAge}` : ""}.` : null,
    priceOk ? `The median house sale was ${money(d.price!.median!)} in the ${d.price!.quarter} (${d.price!.sales} sales).` : null,
    train ? `The nearest train station is ${train.stop.replace(/ Railway Station$/, "")}, ${train.km} km away.` : tram ? `The nearest tram stop is ${tram.km} km away.` : null,
  ].filter(Boolean).join(" ");

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Place", name: `${name} SA ${p.postcode}`, geo: { "@type": "GeoCoordinates", latitude: d.lat, longitude: d.lng }, address: { "@type": "PostalAddress", addressLocality: name, addressRegion: "SA", postalCode: p.postcode, addressCountry: "AU" } },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Suburbs", item: "https://www.ozirealty.com.au/suburbs" }, { "@type": "ListItem", position: 2, name }] },
    ],
  };

  return (
    <>
      <header className="sg-hero">
        <div className="wrap">
          <p className="sg-crumb"><Link href="/suburbs">Suburbs</Link> › {name}</p>
          <h1>{name} SA {p.postcode}</h1>
          <p className="sg-sub">Suburb guide: house prices, schools, transport and people</p>
          <div className="sg-facts">
            <span>📍 {d.gpoKm} km from the city</span>
            {c && <span>👥 {c.population.toLocaleString("en-AU")} people</span>}
            {priceOk && <span>🏠 Median {money(d.price!.median!)}</span>}
          </div>
        </div>
      </header>

      <div className="sg-mapwrap">
        <SuburbMap me={{ slug: p.slug, name, shape: d.shape }} others={shapes} />
        <p className="sg-src sg-src--map">🏛️ {SRC.map}</p>
      </div>

      <nav className="sg-tabs" aria-label="On this page">
        <div className="wrap">
          <a href="#sg-overview">Overview</a>
          {priceOk && <a href="#sg-prices">Prices</a>}
          {c && <a href="#sg-people">People</a>}
          {d.schools.length > 0 && <a href="#sg-schools">Schools</a>}
          {d.transport.length > 0 && <a href="#sg-transport">Transport</a>}
          {projects.length > 0 && <a href="#sg-newhomes">New homes</a>}
          {d.neighbours.length > 0 && <a href="#sg-nearby">Nearby</a>}
        </div>
      </nav>

      <main className="sg-body wrap">
        <section id="sg-overview" className="sg-sec">
          <h2>{name} at a glance</h2>
          <p className="sg-intro">{intro}</p>
          <div className="sg-two">
            {priceOk && <div><span>Median house sale</span><b>{money(d.price!.median!)}</b></div>}
            {priceOk && <div><span>Houses sold ({d.price!.quarter.replace(" quarter", " qtr")})</span><b>{d.price!.sales}</b></div>}
            {c?.medianAge && <div><span>Median age</span><b>{c.medianAge}</b></div>}
            {c?.renting != null && <div><span>Renting</span><b>{c.renting}%</b></div>}
          </div>
        </section>

        {onMarket.length > 0 && (
          <section className="sg-sec">
            <h2>For sale and rent in {name}</h2>
            <div className="grid">{onMarket.map((l) => <ListingCard key={l.id} l={l} />)}</div>
          </section>
        )}

        <section id="sg-prices" className="sg-sec">
          <h2>House prices in {name}</h2>
          {priceOk ? (
            <>
              <p className="sg-mut">Median house sale price, {d.price!.quarter}</p>
              <p className="sg-big">{money(d.price!.median!)}</p>
              <p className="sg-mut">
                {d.price!.sales} sales
                {changeWord && d.price!.prevMedian ? ` · ${changeWord} the same quarter last year (${money(d.price!.prevMedian)}, ${d.price!.prevSales} sales)` : ""}
              </p>
            </>
          ) : (
            <p className="sg-mut">Too few house sales in {name} last quarter for a reliable median, so none is shown.</p>
          )}
          {priceOk && <p className="sg-src">🏛️ {SRC.vg}</p>}
          <Hook icon="🏠" title={`Own in ${name}?`} sub="See what your home is worth: free appraisal" href={`/free-property-appraisal-sa?suburb=${q}#enquire`} />
        </section>

        {c && (
          <section id="sg-people" className="sg-sec">
            <h2>Who lives in {name}</h2>
            <div className="sg-two">
              <div><span>Population</span><b>{c.population.toLocaleString("en-AU")}</b></div>
              {c.householdSize && <div><span>Average household</span><b>{c.householdSize} people</b></div>}
              {c.householdIncomeWeekly && <div><span>Median household income</span><b>{money(c.householdIncomeWeekly)}/wk</b></div>}
              {c.rentWeekly && <div><span>Median rent (2021)</span><b>{money(c.rentWeekly)}/wk</b></div>}
            </div>
            {c.ownedOutright != null && c.mortgaged != null && c.renting != null && (
              <>
                <p className="sg-mut" style={{ marginTop: 12 }}>How homes are held</p>
                <div className="sg-ten" aria-hidden="true">
                  <i style={{ flex: c.ownedOutright, background: "#0b1a33" }} />
                  <i style={{ flex: c.mortgaged, background: "#5b7bd6" }} />
                  <i style={{ flex: c.renting, background: "#f2a57e" }} />
                  <i style={{ flex: Math.max(0, 100 - c.ownedOutright - c.mortgaged - c.renting), background: "#ddd" }} />
                </div>
                <p className="sg-leg">
                  <span><i style={{ background: "#0b1a33" }} />Owned outright {c.ownedOutright}%</span>
                  <span><i style={{ background: "#5b7bd6" }} />Mortgage {c.mortgaged}%</span>
                  <span><i style={{ background: "#f2a57e" }} />Renting {c.renting}%</span>
                </p>
              </>
            )}
            <p className="sg-src">🏛️ {SRC.abs}</p>
            <Hook tone="green" icon="🔑" title="Thinking of renting yours out?" sub={`Free rental report for ${name}`} href={`/property-rental-report?suburb=${q}#enquire`} />
          </section>
        )}

        {d.schools.length > 0 && (
          <section id="sg-schools" className="sg-sec">
            <h2>Government schools near {name}</h2>
            <ul className="sg-li">
              {d.schools.map((s) => (
                <li key={s.name}><span>🏫 {s.name}<em>{s.type}</em></span><b>{s.km} km</b></li>
              ))}
            </ul>
            <p className="sg-mut">Straight-line distance from the middle of {name}. Catholic and independent schools aren&apos;t in the government dataset.</p>
            <p className="sg-src">🏛️ {SRC.edu}</p>
            <Hook tone="blue" icon="🔍" title="Buying near these schools?" sub="Esi can find and negotiate for you" href={`/buyer-agent-adelaide?suburb=${q}#enquire`} />
          </section>
        )}

        {d.transport.length > 0 && (
          <section id="sg-transport" className="sg-sec">
            <h2>Getting around {name}</h2>
            <ul className="sg-li">
              {train && <li><span>🚆 Train · {train.stop.replace(/ Railway Station$/, " Station")}</span><b>{train.km} km</b></li>}
              {tram && <li><span>🚋 Tram · {tram.stop}</span><b>{tram.km} km</b></li>}
              {bus && <li><span>🚌 Bus · {bus.stop}</span><b>{bus.km < 1 ? `${Math.round(bus.km * 1000)} m` : `${bus.km} km`}</b></li>}
            </ul>
            {bus && bus.routes.length > 0 && <p className="sg-mut">Bus routes within 800 m: {bus.routes.join(", ")}</p>}
            <p className="sg-src">🏛️ {SRC.metro}</p>
          </section>
        )}

        {projects.length > 0 && (
          <section id="sg-newhomes" className="sg-sec sg-dark">
            <h2>New homes near {name}</h2>
            <ul className="sg-li">
              {projects.map((pr) => (
                <li key={`${pr.suburb}${pr.title}`}><span>🏗️ {pr.suburb} · {pr.title}</span><b>{pr.same ? `in ${name}` : `${pr.km} km`}</b></li>
              ))}
            </ul>
            <Hook icon="🏗️" title="See prices, specs and build times" sub="All new homes and house-and-land" href="/new-homes-adelaide" />
          </section>
        )}

        {settled.length > 0 && (
          <section className="sg-sec">
            <h2>Sold and leased in {name}</h2>
            <div className="grid">{settled.map((l) => <ListingCard key={l.id} l={l} />)}</div>
          </section>
        )}

        {shapes.length > 0 && (
          <section id="sg-nearby" className="sg-sec">
            <h2>Suburbs around {name}</h2>
            <div className="sg-nb">
              {shapes.sort((a, b) => a.name.localeCompare(b.name)).map((s) => <Link key={s.slug} href={`/suburbs/${s.slug}`}>{s.name}</Link>)}
            </div>
          </section>
        )}

        <p className="sg-foot">General information from the government sources named under each section, not advice. Prepared by {AGENCY.name}, {AGENCY.licence}.</p>
      </main>

      <CtaBand heading={`Thinking about ${name}?`} headingEm="Talk it through." label="Book a free consultation" href="/contact#meeting" />

      <SuburbBar me={{ slug: p.slug, name, median: priceOk ? d.price!.median : null, gpoKm: d.gpoKm, school: d.schools[0]?.name ?? null }} formKey={formKey} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </>
  );
}
