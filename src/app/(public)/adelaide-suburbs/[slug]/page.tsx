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
import { SuburbTabs } from "@/components/public/suburb/suburb-tabs";
import { SuburbSections, SRC } from "@/components/public/suburb/suburb-detail";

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

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await suburbProfile((await params).slug);
  if (!p) return {};
  const d = p.data;
  const bits = [d.price?.median && (d.price.sales ?? 0) >= 5 ? `median house sale ${money(d.price.median)}` : null, d.census ? `${d.census.population.toLocaleString("en-AU")} residents` : null, `${d.gpoKm} km from the city`].filter(Boolean);
  return {
    title: `${p.name} SA ${p.postcode} suburb guide: house prices, schools and transport`,
    description: `${p.name} suburb guide: ${bits.join(", ")}. Schools, public transport and neighbouring suburbs, from official government data.`,
    alternates: { canonical: `/adelaide-suburbs/${p.slug}` },
    robots: p.indexable ? undefined : { index: false, follow: true },
  };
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
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Suburbs", item: "https://www.ozirealty.com.au/adelaide-suburbs" }, { "@type": "ListItem", position: 2, name }] },
    ],
  };

  return (
    <>
      <header className="sg-hero">
        <div className="wrap">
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

      <SuburbTabs
        tabs={[
          { id: "sg-overview", label: "Overview" },
          ...(priceOk ? [{ id: "sg-prices", label: "Prices" }] : []),
          ...(c ? [{ id: "sg-people", label: "People" }] : []),
          ...(d.schools.length ? [{ id: "sg-schools", label: "Schools" }] : []),
          ...(d.transport.length ? [{ id: "sg-transport", label: "Transport" }] : []),
          ...(projects.length ? [{ id: "sg-newhomes", label: "New homes" }] : []),
          ...(d.neighbours.length ? [{ id: "sg-nearby", label: "Nearby" }] : []),
        ]}
      />

      <main className="sg-body wrap">
        <SuburbSections name={name} d={d} projects={projects} neighbours={shapes} onMarket={onMarket.length > 0 ? (
          <section className="sg-sec">
            <h2>For sale and rent in {name}</h2>
            <div className="grid">{onMarket.map((l) => <ListingCard key={l.id} l={l} />)}</div>
          </section>
        ) : null} settled={settled.length > 0 ? (
          <section className="sg-sec">
            <h2>Sold and leased in {name}</h2>
            <div className="grid">{settled.map((l) => <ListingCard key={l.id} l={l} />)}</div>
          </section>
        ) : null} />
        <p className="sg-foot">General information from the government sources named under each section, not advice. Prepared by {AGENCY.name}, {AGENCY.licence}.</p>
      </main>

      <CtaBand heading={`Thinking about ${name}?`} headingEm="Talk it through." label="Book a free consultation" href="/contact#meeting" />

      <SuburbBar me={{ slug: p.slug, name, median: priceOk ? d.price!.median : null, gpoKm: d.gpoKm, school: d.schools[0]?.name ?? null }} formKey={formKey} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </>
  );
}
