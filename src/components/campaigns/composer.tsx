"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Home, MessageSquareText, Search, Sparkles, Loader2, Users } from "lucide-react";
import type { ComposeData } from "@/server/queries/compose";
import type { EmailCard } from "@/db/schema";
import { previewComposeEmail, startComposeEmail } from "@/server/actions/compose-email";

/**
 * The email composer on /campaigns (owner-approved preview, 2026-11-20): four steps,
 * what it is about → who gets it → what it should say → check and send for OK. AI
 * writes one personal draft per person; every draft goes to "Waiting for my OK".
 */

type Tone = "warm" | "short" | "investor";
type SampleDraft = { subject: string; body: string; reviewNote: string | null; card: EmailCard | null };
const TONES: { v: Tone; label: string }[] = [
  { v: "warm", label: "Warm" },
  { v: "short", label: "Short and direct" },
  { v: "investor", label: "Investor numbers" },
];
/** Three steps (owner, 2026-11-24): the sample and the send sit together on the last one. */
const STEPS = ["What is it about?", "Who gets it?", "Write it and send for OK"];

export function Composer({
  data,
  startOpen = false,
  to,
  audience,
  resume = false,
}: {
  data: ComposeData;
  startOpen?: boolean;
  to?: string;
  /** Back from the audience builder (2026-11-23): tick this saved audience. */
  audience?: string;
  /** Back from the audience builder without saving: restore the draft as it was. */
  resume?: boolean;
}) {
  /** From a contact page (2026-11-20): the email starts addressed to that one person. */
  const toPerson = to ? data.people.find((p) => p.id === to) ?? null : null;
  const router = useRouter();
  const [open, setOpen] = React.useState(startOpen);
  const [step, setStep] = React.useState(0);
  const [kind, setKind] = React.useState<"property" | "general" | null>(null);
  /** Several properties in one email (owner, 2026-11-24), in the order ticked. */
  const [listingIds, setListingIds] = React.useState<string[]>([]);
  const [homeQ, setHomeQ] = React.useState("");
  const toggleHome = (id: string) =>
    setListingIds((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 5 ? s : [...s, id]));
  const [groups, setGroups] = React.useState<Set<string>>(new Set(toPerson ? [] : ["matched"]));
  const [hand, setHand] = React.useState<Set<string>>(new Set(toPerson ? [toPerson.id] : []));
  const [removed, setRemoved] = React.useState<Set<string>>(new Set());
  const [q, setQ] = React.useState("");
  const [tone, setTone] = React.useState<Tone>("warm");
  const [note, setNote] = React.useState("");
  const [name, setName] = React.useState("");
  const [sample, setSample] = React.useState<{ subject: string; html: string; reviewNote: string | null; who: string; whoId: string; key: string; draft: SampleDraft } | null>(null);
  /** What the sample was written from: reused for that person only while this still matches. */
  const sampleKey = (whoId: string) => JSON.stringify([whoId, listingIds, tone, note]);
  const [busy, setBusy] = React.useState<"preview" | "send" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  /** Send failures get their own line beside the button: the sample error sits well above it (2026-12-17). */
  const [sendError, setSendError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState<{ campaignId: string; count: number; noConsent: number; held: number } | null>(null);
  const rootRef = React.useRef<HTMLElement>(null);

  const picked = kind === "property" ? listingIds.map((id) => data.homes.find((h) => h.listingId === id)).filter((h): h is (typeof data.homes)[number] => !!h) : [];
  const home = picked[0] ?? null;
  const shownHomes = React.useMemo(() => {
    const words = homeQ.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return data.homes;
    return data.homes.filter((h) => {
      const t = [h.label, h.priceDisplay, h.beds ? `${h.beds} bed` : null, h.section === "new_homes" ? "new homes project" : null, h.section === "email_only" ? "email only" : null].filter(Boolean).join(" ").toLowerCase();
      return words.every((w) => t.includes(w));
    });
  }, [data.homes, homeQ]);
  const audienceMembers = React.useMemo(
    () => new Map(data.audiences.map((a) => [a.id, new Set(a.members)])),
    [data.audiences],
  );

  const chosen = React.useMemo(() => {
    const ids = new Set<string>();
    for (const p of data.people) {
      const inGroup =
        (groups.has("matched") && picked.some((h) => p.matches[h.propertyId] !== undefined)) ||
        (groups.has("all") && p.canEmail) ||
        [...groups].some((g) => g.startsWith("role:") && p.roles.includes(g.slice(5))) ||
        [...groups].some((g) => g.startsWith("tag:") && p.tags.includes(g.slice(4))) ||
        [...groups].some((g) => g.startsWith("seg:") && !!audienceMembers.get(g.slice(4))?.has(p.id));
      if ((inGroup || hand.has(p.id)) && !removed.has(p.id)) ids.add(p.id);
    }
    return data.people
      .filter((p) => ids.has(p.id))
      .sort((a, b) => (home ? (b.matches[home.propertyId] ?? 0) - (a.matches[home.propertyId] ?? 0) : 0));
  }, [data.people, groups, hand, removed, home, audienceMembers]);
  const reachable = chosen.filter((p) => p.canEmail);
  const matchedCount = data.people.filter((p) => picked.some((h) => p.matches[h.propertyId] !== undefined)).length;
  const aboutLabel = picked.length > 1 ? picked.map((h) => h.label).join(" · ") : home?.label ?? "";
  const emailable = data.people.filter((p) => p.canEmail).length;

  const toggleGroup = (g: string) =>
    setGroups((s) => {
      const n = new Set(s);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      return n;
    });

  /**
   * Audience builder round trip (owner, 2026-11-23). Going to the builder used to lose
   * the email being written, and the audience built there never came back. The draft is
   * kept in sessionStorage (this tab only) and restored on return, with the new saved
   * audience ticked.
   */
  const DRAFT_KEY = "ozi.compose.draft";
  function goToBuilder() {
    try {
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ kind, listingIds, groups: [...groups], hand: [...hand], removed: [...removed], tone, note, name }),
      );
    } catch {
      /* private mode: the builder still works, the draft is just not kept */
    }
    router.push("/campaigns/new?return=compose");
  }
  React.useEffect(() => {
    const useAudience = !!audience && data.audiences.some((a) => a.id === audience);
    if (!useAudience && !resume) return;
    let d: {
      kind?: "property" | "general" | null;
      listingId?: string;
      listingIds?: string[];
      groups?: string[];
      hand?: string[];
      removed?: string[];
      tone?: Tone;
      note?: string;
      name?: string;
    } | null = null;
    try {
      d = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "null");
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      d = null;
    }
    if (d?.kind) setKind(d.kind);
    if (d?.listingIds?.length) setListingIds(d.listingIds);
    else if (d?.listingId) setListingIds([d.listingId]);
    setGroups(new Set([...(d?.groups ?? []), ...(useAudience ? [`seg:${audience}`] : [])]));
    if (d?.hand) setHand(new Set(d.hand));
    if (d?.removed) setRemoved(new Set(d.removed));
    if (d?.tone) setTone(d.tone);
    if (d?.note) setNote(d.note);
    if (d?.name) setName(d.name);
    setOpen(true);
    // Without a saved draft the email type is still unchosen, so start there.
    setStep(d?.kind ? 1 : 0);
    if (!d?.kind) setKind(null);
    // Runs once, on arrival from the builder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const found = q.trim().length > 1
    ? data.people.filter((p) => `${p.name} ${p.suburb ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8)
    : [];

  const canNext = [
    kind === "general" || !!home,
    reachable.length > 0,
    kind === "property" || note.trim().length >= 10,
  ][step];

  function go(n: number) {
    setError(null);
    setStep(n);
  }

  async function makeSample() {
    const who = reachable[0];
    if (!who) return setError(chosen.length ? "None of the people chosen can be emailed (no email consent). Go back to step 1 and pick someone who can." : "Choose at least one person in step 1 first.");
    if (kind === "general" && note.trim().length < 10) return setError("Write a line or two in the box above about what the email should say, then press Show me a sample.");
    setBusy("preview");
    setError(null);
    try {
      const r = await previewComposeEmail({ listingIds: picked.map((h) => h.listingId), tone, note, contactId: who.id });
      if (!r.ok) setError(r.error);
      else setSample({ ...r.data, who: who.name, whoId: who.id, key: sampleKey(who.id) });
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }

  React.useEffect(() => {
    if (sendError) document.getElementById("compose-send-error")?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [sendError]);

  async function send() {
    setBusy("send");
    setSendError(null);
    try {
      const r = await startComposeEmail({
        listingIds: picked.map((h) => h.listingId),
        tone,
        note,
        name,
        contactIds: reachable.map((p) => p.id),
        // The sample becomes that person's draft when nothing changed since (owner, 2026-11-24).
        sample: sample && sample.key === sampleKey(sample.whoId) && reachable.some((p) => p.id === sample.whoId) ? { contactId: sample.whoId, ...sample.draft } : undefined,
      });
      if (!r.ok) {
        const fields = Object.entries(r.fieldErrors ?? {}).map(([k, v]) => `${k}: ${v?.[0] ?? "invalid"}`);
        setSendError(fields.length ? `${r.error} (${fields.join("; ")})` : r.error);
      } else {
        // Straight to the review screen: drafts appear there as they are written.
        router.push(`/campaigns/${r.data.campaignId}/review`);
      }
    } catch {
      setSendError("Could not reach the server. Try again.");
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setDone(null);
    setSample(null);
    setNote("");
    setName("");
    setHand(new Set());
    setRemoved(new Set());
    setKind(null);
    setStep(0);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] text-white text-[15px] font-bold px-5 min-h-12 hover:opacity-90"
      >
        + New email
      </button>
    );
  }

  const opt = (sel: boolean) =>
    `text-left rounded-2xl border-[1.5px] p-3.5 transition ${sel ? "border-[var(--accent)] ring-[3px] ring-[var(--accent)]/15" : "hover:surface-2"}`;
  const selStyle = (sel: boolean) => (sel ? { borderColor: "var(--accent)" } : undefined);
  const pill = (sel: boolean) =>
    `rounded-full border-[1.5px] px-3 min-h-9 text-[13.5px] font-semibold ${sel ? "border-[var(--accent)] bg-[var(--accent)]/10" : "hover:surface-2"}`;

  const first = kind === "general" ? 1 : 0;

  if (!kind) {
    return (
      <section className="surface-2 border rounded-2xl p-5" aria-label="Start a new email">
        {toPerson && (
          <p className="mb-3 rounded-xl bg-[var(--surface)] px-3 py-2 text-[14.5px]">
            <b>To:</b> {toPerson.name}
            {!toPerson.canEmail && <span className="text-[#9a6a00] dark:text-[#f0c14b]"> · can&rsquo;t be emailed: {toPerson.why}</span>}
          </p>
        )}
        <p className="text-[19px] font-extrabold">What kind of email?</p>
        <p className="text-2 mb-4">Choose first. The next steps change to fit.</p>
        <div className="grid sm:grid-cols-2 gap-3.5">
          {(
            [
              { k: "property", icon: Home, t: "About a property", d: "New listing, price change, open home. Comes with the visual property card.", n: "2 steps" },
              { k: "general", icon: MessageSquareText, t: "A general message", d: "Market update, seasonal note, news. A personal note with your signature.", n: "3 steps" },
            ] as const
          ).map((o) => (
            <button
              key={o.k}
              type="button"
              disabled={o.k === "property" && !data.homes.length}
              onClick={() => {
                setKind(o.k);
                setStep(o.k === "general" ? 1 : 0);
              }}
              className="text-left rounded-2xl border-2 p-5 flex flex-col gap-1.5 hover:ring-4 hover:ring-[var(--accent)]/15 disabled:opacity-50"
            >
              <span className="w-11 h-11 rounded-xl bg-[var(--accent)]/10 text-[var(--accent)] grid place-items-center">
                <o.icon size={22} />
              </span>
              <b className="text-[18px] mt-1">{o.t}</b>
              <small className="text-2 text-[14px]">{o.d}</small>
              <span className="font-bold text-[var(--accent)] mt-1">{o.n} · Start →</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setOpen(false)} className="mt-4 rounded-xl font-semibold text-2 px-3 min-h-10 hover:bg-[var(--surface)]">
          Close
        </button>
      </section>
    );
  }

  return (
    <section ref={rootRef} className="surface-2 border rounded-2xl overflow-hidden" aria-label="New email">
      <div className="flex items-center gap-3 px-5 py-3 border-b font-bold">
        <span>
          <Check size={15} className="inline mr-1 text-[var(--accent)]" />
          {kind === "property" ? "About a property" : "A general message"}
        </span>
        {!done && (
          <button type="button" onClick={() => setKind(null)} className="text-[13.5px] text-[var(--accent)] underline underline-offset-2">
            Change
          </button>
        )}
      </div>
      <div className="flex border-b overflow-x-auto" role="tablist">
        {STEPS.map((s, i) => i < first ? null : (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={i === step}
            onClick={() => (i <= step || canNext ? go(i) : null)}
            style={{ boxShadow: i === step ? "inset 0 -3px 0 var(--accent)" : undefined }}
            className={`flex-1 min-w-[150px] text-left px-4 py-3 ${i === step ? "bg-[var(--accent)]/[0.06]" : "hover:bg-[var(--surface)]"}`}
          >
            <span className="block text-[11.5px] font-bold uppercase tracking-wider text-2">Step {i + 1 - first}</span>
            <strong className={`text-[15px] ${i === step ? "" : "text-2"}`}>
              {s}
              {i < step && <Check size={14} className="inline ml-1 text-[#1f7a4d]" />}
            </strong>
          </button>
        ))}
      </div>

      {!done && step >= 1 && <ToBar people={chosen} onRemove={(id) => setRemoved((s) => new Set(s).add(id))} />}

      {/* The email is 600px wide; the preview column must fit it plus padding, or the
          right side is cut off (owner, 2026-11-23). */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,660px)]">
        <div className="p-5 min-w-0 lg:border-r">
          {done ? (
            <div className="space-y-3">
              <p className="text-[19px] font-extrabold">Done. {done.count} personal {done.count === 1 ? "email is" : "emails are"} being written.</p>
              <p className="text-2">
                They appear on the review screen within a minute or two. Nothing is sent until you approve it there.
                {done.noConsent ? ` ${done.noConsent} left out for no email consent.` : ""}
                {done.held ? ` ${done.held} held back: emailed this week or already waiting.` : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href={`/campaigns/${done.campaignId}/review`} className="inline-flex items-center rounded-xl bg-[var(--accent)] text-white font-bold px-4 min-h-11">
                  Review and send
                </Link>
                <button type="button" onClick={reset} className="rounded-xl border font-bold px-4 min-h-11 hover:surface-2">
                  Write another email
                </button>
              </div>
            </div>
          ) : (
            <>
              {step === 0 && (
                <div>
                  <p className="text-[19px] font-extrabold">Which property?</p>
                  <p className="text-2 mb-4">Tick one or several (up to 5). Each gets its own card under the email, in the order ticked.</p>
                  {kind === "property" && (
                    <>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <input
                        type="search"
                        value={homeQ}
                        onChange={(e) => setHomeQ(e.target.value)}
                        placeholder="Search by suburb, street, project or price"
                        aria-label="Search properties"
                        className="flex-1 min-w-[220px] rounded-xl border px-3 min-h-11 bg-transparent"
                      />
                      <span className="text-2 text-[13px]">{listingIds.length} chosen{listingIds.length >= 5 ? " (most allowed)" : ""}</span>
                      {listingIds.length > 0 && (
                        <button type="button" onClick={() => setListingIds([])} className="text-[13px] font-semibold text-[var(--accent)] hover:underline">Clear</button>
                      )}
                    </div>
                    <div className="mt-3 max-h-[440px] overflow-y-auto rounded-xl border divide-y">
                      {shownHomes.map((h) => {
                        const n = listingIds.indexOf(h.listingId);
                        return (
                        <div key={h.listingId} className={`flex items-start gap-3 px-3 py-2.5 ${n >= 0 ? "bg-[var(--accent)]/[0.07]" : ""}`}>
                          <label className="shrink-0 grid place-items-center w-8 h-8 cursor-pointer" title={n >= 0 ? `Chosen ${n + 1}. Untick to remove` : "Tick to include"}>
                            <input
                              type="checkbox"
                              checked={n >= 0}
                              disabled={n < 0 && listingIds.length >= 5}
                              onChange={() => toggleHome(h.listingId)}
                              aria-label={`Include ${h.label}`}
                              className="w-[18px] h-[18px] accent-[var(--accent)] cursor-pointer"
                            />
                          </label>
                          <div className="min-w-0 flex-1">
                          <b className="block truncate text-[14px]" title={h.label}>{n >= 0 && <span className="inline-grid place-items-center w-[18px] h-[18px] mr-1.5 rounded-full bg-[var(--accent)] text-white text-[10.5px] align-[2px]">{n + 1}</span>}{h.label}</b>
                          {(() => {
                            // Price, specs and a one-line brief per property (owner, 2026-12-10).
                            const tag = h.section === "email_only" ? "Email only" : h.status === "draft" ? "Not live yet" : h.status === "under_offer" ? "Under offer" : null;
                            const kind = h.listingType === "rent" ? "Rent" : h.propertyType ? h.propertyType[0].toUpperCase() + h.propertyType.slice(1) : null;
                            const specs = [
                              h.beds ? `🛏 ${h.beds}` : null,
                              h.baths ? `🛁 ${h.baths}` : null,
                              h.parking ? `🚗 ${h.parking}` : null,
                              h.floorM2 ? `📐 ${Math.round(Number(h.floorM2))} m²` : null,
                              h.landM2 ? `🌳 ${Math.round(Number(h.landM2))} m² land` : null,
                            ].filter(Boolean);
                            return (
                              <>
                                {tag && <span className="inline-block mt-0.5 rounded-full border px-1.5 text-[10px] font-bold uppercase tracking-wide text-[#b45309] border-[#b45309]/40">{tag}</span>}
                                <span className="block text-[13.5px] font-bold mt-0.5">
                                  {h.priceDisplay || "No price wording yet"}
                                  {kind && <span className="font-normal text-2"> · {kind}</span>}
                                </span>
                                {specs.length > 0 && <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] mt-0.5">{specs.map((x) => <span key={x}>{x}</span>)}</span>}
                                {h.brief && <small className="text-2 block truncate text-[12.5px] mt-0.5" title={h.brief}>{h.brief}</small>}
                              </>
                            );
                          })()}
                          </div>
                        </div>
                        );
                      })}
                      {!data.homes.length && <p className="text-2 p-3">No live or draft listings yet.</p>}
                      {!!data.homes.length && !shownHomes.length && <p className="text-2 p-3">Nothing matches &quot;{homeQ}&quot;.</p>}
                    </div>
                    </>
                  )}
                </div>
              )}

              {step === 1 && (
                <div>
                  <p className="text-[19px] font-extrabold">Who should get it?</p>
                  <p className="text-2 mb-4">Tick one or more groups, and add anyone by name. Anyone without email consent is left out automatically.</p>
                  <div className="space-y-2">
                    {home && (
                      <GroupRow checked={groups.has("matched")} onChange={() => toggleGroup("matched")} title="Buyers matched to this property" hint="From Matching, best fit first" n={matchedCount} />
                    )}
                    <GroupRow checked={groups.has("all")} onChange={() => toggleGroup("all")} title="Everyone I can email" hint="Every contact with email consent" n={emailable} />
                  </div>
                  {data.roles.length > 0 && (
                    <>
                      <p className="font-bold text-[13.5px] mt-4 mb-2">By role</p>
                      <div className="flex flex-wrap gap-1.5">
                        {data.roles.map((r) => (
                          <button key={r.role} type="button" style={selStyle(groups.has(`role:${r.role}`))} className={pill(groups.has(`role:${r.role}`))} onClick={() => toggleGroup(`role:${r.role}`)}>
                            {r.label} <span className="text-2 font-normal">{r.n}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {data.tags.length > 0 && (
                    <>
                      <p className="font-bold text-[13.5px] mt-4 mb-2">By tag</p>
                      <div className="flex flex-wrap gap-1.5">
                        {data.tags.map((t) => (
                          <button key={t.tag} type="button" style={selStyle(groups.has(`tag:${t.tag}`))} className={pill(groups.has(`tag:${t.tag}`))} onClick={() => toggleGroup(`tag:${t.tag}`)}>
                            {t.tag} <span className="text-2 font-normal">{t.n}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {data.audiences.length > 0 && (
                    <>
                      <p className="font-bold text-[13.5px] mt-4 mb-2">Saved audiences</p>
                      <div className="flex flex-wrap gap-1.5">
                        {data.audiences.map((a) => (
                          <button key={a.id} type="button" style={selStyle(groups.has(`seg:${a.id}`))} className={pill(groups.has(`seg:${a.id}`))} onClick={() => toggleGroup(`seg:${a.id}`)}>
                            {a.name} <span className="text-2 font-normal">{a.members.length}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  <p className="font-bold text-[13.5px] mt-4 mb-2">Add someone by name</p>
                  <div className="relative">
                    <Search size={15} className="absolute left-3 top-3 text-2" />
                    <input
                      id="compose-search"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Type a name or suburb"
                      className="w-full surface-2 border-[1.5px] rounded-xl pl-9 pr-3 min-h-11"
                    />
                  </div>
                  {found.length > 0 && (
                    <div className="mt-1.5 border rounded-xl divide-y">
                      {found.map((p) => {
                        const inIt = chosen.some((c) => c.id === p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left hover:surface-2"
                            onClick={() => {
                              if (inIt) setRemoved((s) => new Set(s).add(p.id));
                              else {
                                setHand((s) => new Set(s).add(p.id));
                                setRemoved((s) => {
                                  const n = new Set(s);
                                  n.delete(p.id);
                                  return n;
                                });
                              }
                            }}
                          >
                            <span>
                              {p.name} {p.suburb && <small className="text-2">· {p.suburb}</small>}
                              {!p.canEmail && <small className="text-[#9a6a00]"> · {p.why}</small>}
                            </span>
                            <span className="text-[13px] font-bold text-[var(--accent)]">{inIt ? "Remove" : "Add"}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-2 mt-4">
                    <Tally n={chosen.length} label="chosen" />
                    <Tally n={chosen.length - reachable.length} label="can't be emailed, left out" warn />
                    <Tally n={reachable.length} label="will get it" />
                  </div>
                  {chosen.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-3 max-h-40 overflow-y-auto">
                      {chosen.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          title={p.canEmail ? "Remove" : p.why ?? ""}
                          onClick={() => setRemoved((s) => new Set(s).add(p.id))}
                          className={`rounded-full bg-[var(--surface)] px-2.5 py-1 text-[13px] ${p.canEmail ? "" : "line-through text-2"}`}
                        >
                          {p.name}{p.canEmail ? "" : ` (${p.why})`} ×
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-[13px] text-2 mt-3">
                    Need finer filters (budget, timeline, intent)?{" "}
                    <button type="button" onClick={goToBuilder} className="underline underline-offset-2 font-semibold">
                      Build an audience
                    </button>
                    . Save it there and it comes back here, ticked, with this email as you left it.
                  </p>
                </div>
              )}

              {step === 2 && (
                <div>
                  <p className="text-[19px] font-extrabold">What should it say?</p>
                  <p className="text-2 mb-4">
                    Tell the AI in a line or two. It writes a separate email for each person, with their first name and what they told you.
                  </p>
                  <p className="font-bold text-[13.5px] mb-2">Tone</p>
                  <div className="flex flex-wrap gap-1.5">
                    {TONES.map((t) => (
                      <button key={t.v} type="button" className={pill(tone === t.v)} onClick={() => setTone(t.v)}>
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <label htmlFor="compose-note" className="block font-bold text-[13.5px] mt-4 mb-2">
                    {home ? "Anything to mention? (optional)" : "What is the email about?"}
                  </label>
                  <textarea
                    id="compose-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={5}
                    maxLength={6000}
                    placeholder={
                      home
                        ? "e.g. Open home this Saturday 11 to 11:30. Only 3 left in the release."
                        : "e.g. Adelaide's spring market update: more listings, buyers still active. Offer a free appraisal."
                    }
                    className="w-full surface-2 border-[1.5px] rounded-xl px-3 py-2.5 leading-relaxed"
                  />
                  <button
                    type="button"
                    onClick={makeSample}
                    disabled={busy !== null}
                    className="mt-3 inline-flex items-center gap-2 rounded-xl border-[1.5px] font-bold px-4 min-h-11 hover:surface-2 disabled:opacity-50"
                  >
                    {busy === "preview" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} className="text-[var(--accent)]" />}
                    {sample ? "Write the sample again" : "Show me a sample"}
                  </button>
                  {reachable[0] && <p className="text-[13px] text-2 mt-1.5">The sample is written for {reachable[0].name}.</p>}
                  {error && <p role="alert" className="mt-2 rounded-xl bg-[#fde8e8] dark:bg-[#3a1c1c] text-[#a12a2a] dark:text-[#f3a3a3] px-3 py-2.5 text-[14px]">{error}</p>}
                </div>
              )}

              {step === 2 && (
                <div className="mt-6 pt-5 border-t">
                  <p className="text-[16px] font-extrabold">Then send for your OK</p>
                  <p className="text-2 mb-3">This writes one email per person and puts them in <b>Waiting for my OK</b>. You can read, edit or remove any of them there.</p>
                  <ul className="space-y-2">
                    <Li><b>{reachable.length} {reachable.length === 1 ? "person" : "people"}</b> will get it: {reachable.map((p) => p.name).join(", ")}.</Li>
                    {chosen.length > reachable.length && (
                      <Li>
                        Left out: {chosen.filter((p) => !p.canEmail).map((p) => `${p.name} (${p.why})`).join("; ")}.
                      </Li>
                    )}
                    <Li>About: <b>{home ? aboutLabel : "a general message"}</b> · tone: {TONES.find((t) => t.v === tone)?.label}</Li>
                    <Li>Unsubscribe link and agency details are added to every email.</Li>
                    <Li>Consent is checked again at the moment of sending.</Li>
                  </ul>
                  <label htmlFor="compose-name" className="block font-bold text-[13.5px] mt-4 mb-2">Name for your list (optional)</label>
                  <input
                    id="compose-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={home ? home.label : "e.g. Spring market update"}
                    className="w-full surface-2 border-[1.5px] rounded-xl px-3 min-h-11"
                  />
                </div>
              )}

              {error && step !== 2 && <p className="mt-4 rounded-xl bg-[#fde8e8] dark:bg-[#3a1c1c] text-[#a12a2a] dark:text-[#f3a3a3] px-3 py-2.5 text-[14px]">{error}</p>}

              {sendError && step === 2 && (
                <p id="compose-send-error" role="alert" className="mt-6 rounded-xl bg-[#fde8e8] dark:bg-[#3a1c1c] text-[#a12a2a] dark:text-[#f3a3a3] px-3 py-2.5 text-[14px]">
                  {sendError}
                </p>
              )}

              <div className="flex flex-wrap justify-between gap-2 mt-6">
                <div className="flex gap-2">
                  {step > first ? (
                    <button type="button" onClick={() => go(step - 1)} className="rounded-xl border font-bold px-4 min-h-11 hover:surface-2">
                      Back
                    </button>
                  ) : (
                    <button type="button" onClick={() => setKind(null)} className="rounded-xl border font-bold px-4 min-h-11 hover:surface-2">
                      Back
                    </button>
                  )}
                  <button type="button" onClick={() => setOpen(false)} className="rounded-xl font-semibold text-2 px-3 min-h-11 hover:surface-2">
                    Close
                  </button>
                </div>
                {step < 2 ? (
                  <button
                    type="button"
                    disabled={!canNext}
                    onClick={() => go(step + 1)}
                    className="rounded-xl bg-[var(--accent)] text-white font-bold px-5 min-h-11 disabled:opacity-40"
                  >
                    Next: {STEPS[step + 1]}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null || !reachable.length || !canNext}
                    onClick={send}
                    className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] text-white font-bold px-5 min-h-11 disabled:opacity-40"
                  >
                    {busy === "send" && <Loader2 size={16} className="animate-spin" />}
                    Write {reachable.length} {reachable.length === 1 ? "email" : "emails"} for my OK
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        <aside className="p-5 bg-[var(--surface)] min-w-0 border-t lg:border-t-0" aria-label="Email preview">
          <p className="text-[12.5px] font-bold uppercase tracking-wider text-2 mb-2">What they will see</p>
          {sample ? (
            <>
              <div className="surface-2 border rounded-xl px-3 py-2 mb-2 text-[13.5px]">
                <b>Esi Dor · Ozi Realty</b> → {sample.who}
                <br />
                {sample.subject}
              </div>
              {sample.reviewNote && <p className="text-[13px] text-[#9a6a00] mb-2">Check: {sample.reviewNote}</p>}
              <iframe title="Sample email" srcDoc={sample.html} sandbox="" className="w-full h-[640px] rounded-xl border bg-white" />
              <button
                type="button"
                onClick={() => {
                  const url = URL.createObjectURL(new Blob([sample.html], { type: "text/html" }));
                  window.open(url, "_blank", "noopener");
                  setTimeout(() => URL.revokeObjectURL(url), 60_000);
                }}
                className="mt-2 text-[13px] font-semibold text-[var(--accent)] hover:underline"
              >
                Open full size
              </button>
            </>
          ) : (
            <div className="rounded-xl border border-dashed p-5 text-2 text-[14px] leading-relaxed">
              <Users size={18} className="mb-2" />
              {home ? (
                picked.length > 1 ? (
                <>The email opens with a personal note to each person about all {picked.length} properties, then one card for each: <b>{aboutLabel}</b>.</>
              ) : (
                <>The email opens with a personal note to each person, then the <b>{home.label}</b> card: photo, price wording, specs, why it stands out and a button to the listing.</>
              )
              ) : (
                <>A personal note to each person, with your signature and the unsubscribe line.</>
              )}
              <br />
              <br />
              In the last step, press <b>Show me a sample</b> to see a real draft here.
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

function GroupRow({ checked, onChange, title, hint, n }: { checked: boolean; onChange: () => void; title: string; hint: string; n: number }) {
  return (
    <label style={checked ? { borderColor: "var(--accent)" } : undefined} className={`flex items-center gap-3 rounded-xl border-[1.5px] px-3.5 py-2.5 cursor-pointer ${checked ? "border-[var(--accent)]" : ""}`}>
      <input type="checkbox" checked={checked} onChange={onChange} className="w-[18px] h-[18px] accent-[var(--accent)]" />
      <span className="min-w-0">
        <b className="block">{title}</b>
        <small className="text-2">{hint}</small>
      </span>
      <span className="ml-auto font-extrabold tabular-nums">{n}</span>
    </label>
  );
}

function Tally({ n, label, warn }: { n: number; label: string; warn?: boolean }) {
  return (
    <div className="bg-[var(--surface)] rounded-xl px-3 py-2">
      <b className={`block text-[24px] font-extrabold tabular-nums ${warn && n ? "text-[#9a6a00] dark:text-[#f0c14b]" : ""}`}>{n}</b>
      <small className="text-2 text-[12.5px] leading-tight block">{label}</small>
    </div>
  );
}

function Li({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5 bg-[var(--surface)] rounded-xl px-3 py-2.5">
      <Check size={16} className="text-[#1f7a4d] mt-0.5 shrink-0" />
      <span>{children}</span>
    </li>
  );
}

/** Who the email is going to, visible on every step (owner, 2026-11-20). */
function ToBar({ people, onRemove }: { people: ComposeData["people"]; onRemove: (id: string) => void }) {
  const [all, setAll] = React.useState(false);
  const ok = people.filter((p) => p.canEmail);
  const out = people.filter((p) => !p.canEmail);
  const shown = all ? ok : ok.slice(0, 6);
  return (
    <div className="px-5 py-3 border-b bg-[var(--surface)] flex flex-wrap items-center gap-1.5 text-[14px]">
      <b className="mr-1">To:</b>
      {!ok.length && <span className="text-[#9a6a00] dark:text-[#f0c14b] font-semibold">nobody yet: choose people in &ldquo;Who gets it?&rdquo;</span>}
      {shown.map((p) => (
        <span key={p.id} className="inline-flex items-center gap-1 rounded-full surface-2 border px-2.5 py-0.5">
          {p.name}
          <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p.id)} className="text-2 hover:text-[var(--accent)]">
            ×
          </button>
        </span>
      ))}
      {ok.length > 6 && (
        <button type="button" onClick={() => setAll((v) => !v)} className="text-[var(--accent)] font-semibold underline underline-offset-2">
          {all ? "Show fewer" : `+${ok.length - 6} more`}
        </button>
      )}
      {out.length > 0 && (
        <span className="text-[#9a6a00] dark:text-[#f0c14b] text-[13px] ml-1">
          · {out.length} left out ({[...new Set(out.map((p) => p.why))].join(", ")})
        </span>
      )}
    </div>
  );
}
