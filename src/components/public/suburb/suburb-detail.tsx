import Link from "next/link";
import type { SuburbData } from "@/server/public/suburb-profiles";
import type { NearbyProject } from "@/server/public/new-homes-nearby";

/**
 * The suburb guide sections (owner, 2026-12-05), shared by the guide page and the
 * explorer, which shows them under its map when a suburb is tapped. Pure presentation:
 * the data comes from the government sources via the caller.
 */
const money = (n: number) => `$${n.toLocaleString("en-AU")}`;
export const SRC = {
  vg: "Valuer-General of South Australia (data.sa.gov.au, CC BY 4.0)",
  abs: "Australian Bureau of Statistics, 2021 Census (CC BY 4.0)",
  edu: "SA Department for Education, school sites 2023 (CC BY 4.0)",
  metro: "Adelaide Metro timetable data, December 2026 (CC BY 4.0)",
  map: "Suburb boundaries: Government of South Australia (CC BY 4.0)",
};

/**
 * A service hook in a guide section (owner, 2026-12-06, design C): a dark spotlight card
 * that opens with this suburb's own figure, asks the question with the suburb's name,
 * and ends on one clear button.
 */
function Hook({ icon, kicker, ask, em, after = "", go, note, href }: { icon: string; kicker: string; ask: string; em: string; after?: string; go: string; note: string; href: string }) {
  return (
    <Link className="sg-hook" href={href}>
      <span className="sg-hook-shine" aria-hidden="true" />
      <span className="sg-hook-k"><i className="sg-hook-ic" aria-hidden="true">{icon}</i>{kicker}</span>
      <span className="sg-hook-q">{ask}<em>{em}</em>{after}</span>
      <span className="sg-hook-row">
        <span className="sg-hook-go">{go}</span>
        <small>{note}</small>
      </span>
    </Link>
  );
}

export function SuburbSections({
  name,
  d,
  projects,
  neighbours,
  onMarket = null,
  settled = null,
}: {
  name: string;
  d: SuburbData;
  projects: NearbyProject[];
  neighbours: { slug: string; name: string }[];
  onMarket?: React.ReactNode;
  settled?: React.ReactNode;
}) {
  const q = encodeURIComponent(name);
  const priceOk = !!d.price?.median && (d.price.sales ?? 0) >= 5;
  const c = d.census;
  const change = priceOk && d.price!.prevMedian ? (d.price!.median! - d.price!.prevMedian) / d.price!.prevMedian : null;
  const changeWord = change === null ? null : Math.abs(change) < 0.02 ? "about the same as" : change > 0 ? `up ${Math.round(change * 100)}% on` : `down ${Math.round(-change * 100)}% on`;
  const train = d.transport.find((t) => t.mode === "Train");
  const tram = d.transport.find((t) => t.mode === "Tram");
  const bus = d.transport.find((t) => t.mode === "Bus");
  const nearSchools = d.schools.filter((s) => s.km <= 1.5).length;

  // A unique opening paragraph, written from this suburb's own figures.
  const intro = [
    `${name} is ${d.gpoKm} km from the Adelaide CBD${d.price?.council ? `, in the ${d.price.council} area` : ""}.`,
    c ? `At the 2021 Census it was home to ${c.population.toLocaleString("en-AU")} people${c.medianAge ? `, with a median age of ${c.medianAge}` : ""}.` : null,
    priceOk ? `The median house sale was ${money(d.price!.median!)} in the ${d.price!.quarter} (${d.price!.sales} sales).` : null,
    train ? `The nearest train station is ${train.stop.replace(/ Railway Station$/, "")}, ${train.km} km away.` : tram ? `The nearest tram stop is ${tram.km} km away.` : null,
  ].filter(Boolean).join(" ");

  return (
    <>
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

        {onMarket}

        <section id="sg-prices" className="sg-sec">
          <h2>House prices in {name}</h2>
          {priceOk ? (
            <>
              <p className="sg-mut">Median house sale price, {d.price!.quarter}</p>
              <p className="sg-big">{money(d.price!.median!)}</p>
              <p className="sg-mut">
                {d.price!.sales} sales (quarterly medians, weighted by sales)
                {changeWord && d.price!.prevMedian ? ` · ${changeWord} the 12 months before (${money(d.price!.prevMedian)}, ${d.price!.prevSales} sales)` : ""}
              </p>
            </>
          ) : (
            <p className="sg-mut">Too few house sales in {name} over the last 12 months for a reliable median, so none is shown.</p>
          )}
          {priceOk && <p className="sg-src">🏛️ {SRC.vg}</p>}
          <Hook icon="🏠" kicker={priceOk ? `Median house ${money(d.price!.median!)} · last 12 months` : `Few sales here lately`} ask="What is your " em={`${name} home`} after=" worth?" go="Get my free appraisal →" note="Free · no obligation" href={`/free-property-appraisal-sa?suburb=${q}#enquire`} />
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
            <Hook icon="🔑" kicker={c.renting != null ? `${c.renting}% of homes here are rented` : "Renting in this suburb"} ask="Renting out a home in " em={name} after="?" go="Get a free rental report →" note="Free · by email" href={`/property-rental-report?suburb=${q}#enquire`} />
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
            <Hook icon="🎓" kicker={nearSchools > 0 ? `${nearSchools} government ${nearSchools === 1 ? "school" : "schools"} within 1.5 km` : `Nearest school ${d.schools[0].km} km`} ask="Want a home near " em={`${name}'s schools`} after="?" go="Let Esi find it →" note="Free brief · 2 minutes" href={`/buyer-agent-adelaide?suburb=${q}#enquire`} />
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
            <Hook icon="🏗️" kicker={`${projects.length} new ${projects.length === 1 ? "project" : "projects"} near here`} ask="Building new near " em={name} after="?" go="See prices and build times →" note="House-and-land and new homes" href="/new-homes-adelaide" />
          </section>
        )}

        {settled}

        {neighbours.length > 0 && (
          <section id="sg-nearby" className="sg-sec">
            <h2>Suburbs around {name}</h2>
            <div className="sg-nb">
              {[...neighbours].sort((a, b) => a.name.localeCompare(b.name)).map((s) => <Link key={s.slug} href={`/adelaide-suburbs/${s.slug}`}>{s.name}</Link>)}
            </div>
          </section>
        )}

    </>
  );
}

/** The dark suburb header with its fact chips, on the guide page and under the explorer map. */
export function SuburbHeader({ name, postcode, d, link }: { name: string; postcode: string; d: SuburbData; link?: string }) {
  const priceOk = !!d.price?.median && (d.price.sales ?? 0) >= 5;
  return (
    <header className="sg-hero">
      <div className="wrap">
        {link ? <h2 className="sg-h1">{name} SA {postcode}</h2> : <h1>{name} SA {postcode}</h1>}
        <p className="sg-sub">Suburb guide: house prices, schools, transport and people</p>
        <div className="sg-facts">
          <span>📍 {d.gpoKm} km from the city</span>
          {d.census && <span>👥 {d.census.population.toLocaleString("en-AU")} people</span>}
          {priceOk && <span>🏠 Median {money(d.price!.median!)}</span>}
          {link && <Link href={link} className="sg-facts-link">Full guide page →</Link>}
        </div>
      </div>
    </header>
  );
}
