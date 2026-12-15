"use client";

import * as React from "react";
import { useAction } from "@/components/forms/action-form";
import { NETS, Dot, type Net } from "./nets";
import { useRouter } from "next/navigation";
import { retrySocialPost, createContentTask, createSocialIdea, decideSocialGroup, editSocialVersion, redesignSocialImage, setSocialPhoto } from "@/server/actions/social";
import { PhotoPicker, photoQuery } from "@/components/seo/photo-picker";
import type { PlanItem } from "@/server/queries/social";
import { inText, whenText } from "./waiting-list";

/**
 * Social Media page, interactive parts (owner-approved preview, 2026-12-10): the idea
 * box, and the drafts waiting for approval with one version per network. Approving marks
 * an idea ready; posting needs a connected network and never happens from here.
 */

const STYLES = [
  { k: "auto", label: "✨ Let AI pick" },
  { k: "big_number", label: "Big number" },
  { k: "poll", label: "Poll" },
  { k: "celebration", label: "Celebration" },
  { k: "notebook", label: "Notebook" },
  { k: "suburb", label: "Suburb" },
] as const;
const TONES = [
  { k: "friendly", label: "Friendly" },
  { k: "professional", label: "Professional" },
  { k: "fun", label: "Fun" },
  { k: "urgent", label: "Urgent" },
] as const;
const STARTERS = ["🏡 Promote a property: ", "🎉 Celebrate a sale: ", "💡 Share a buyer tip: ", "📊 Market update for ", "❓ Ask followers: "];

export type IdeaSeed = { kind: string; title: string; why: string; prompt: string; listingId?: string };

const box = "rounded-2xl border bg-white dark:surface-2 p-4 sm:p-5";
const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-[13px] font-medium inline-flex items-center gap-1.5 ${on ? "bg-[#14213d] text-white border-[#14213d]" : "hover:surface-3"}`;

export function IdeaBox({ plan, listings }: { ideas?: IdeaSeed[]; plan: PlanItem[]; listings: { value: string; label: string }[] }) {
  const [idea, setIdea] = React.useState("");
  const [nets, setNets] = React.useState<Net[]>(["instagram", "facebook", "linkedin", "google_business"]);
  const [style, setStyle] = React.useState<string>("auto");
  const [tone, setTone] = React.useState<string>("friendly");
  const [listingId, setListingId] = React.useState("");
  const [sourceUrl, setSourceUrl] = React.useState("");
  const [sourceTitle, setSourceTitle] = React.useState("");
  const [more, setMore] = React.useState(false);
  const [done, setDone] = React.useState<number | null>(null);
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const [photos, setPhotos] = React.useState<string[]>([]);
  const [upErr, setUpErr] = React.useState("");
  const [uploading, setUploading] = React.useState(0);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const addFiles = async (files: File[]) => {
    setUpErr("");
    const imgs = files.filter((f) => f.type.startsWith("image/")).slice(0, Math.max(0, 4 - photos.length - uploading));
    if (!imgs.length) return;
    setUploading((n) => n + imgs.length);
    for (const f of imgs) {
      const fd = new FormData();
      fd.append("file", f);
      try {
        const r = await fetch("/api/social-uploads", { method: "POST", body: fd });
        const j = (await r.json()) as { url?: string; error?: string };
        if (j.url) setPhotos((p) => (p.length < 4 ? [...p, j.url!] : p));
        else setUpErr(j.error ?? "Upload failed.");
      } catch {
        setUpErr("Upload failed. Try again.");
      }
      setUploading((n) => n - 1);
    }
  };
  const a = useAction(createSocialIdea, {
    onSuccess: (d) => {
      setDone((d as { count: number }).count);
      setPhotos([]);
      setIdea("");
      setListingId("");
      setSourceUrl("");
      setSourceTitle("");
    },
  });
  const usePlan = (p: PlanItem) => {
    setIdea(
      p.kind === "stock"
        ? `Promote ${p.title}${p.price ? ` (${p.price})` : ""}.`
        : `Make posts from my ${p.kind === "blog" ? "article" : "page"} "${p.title}"${p.search ? `, for people searching "${p.search}"` : ""}. Take its most useful point and link back to it.`,
    );
    setListingId(p.listingId ?? "");
    if (p.listingId) setMore(true);
    setSourceUrl(p.kind === "stock" ? "" : p.url);
    setSourceTitle(p.kind === "stock" ? "" : p.title);
    ref.current?.focus();
    ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  const go = () => {
    setDone(null);
    a.run({ idea, networks: nets, style, tone, listingId: listingId || undefined, sourceUrl: sourceUrl || undefined, photos });
  };

  return (
    <div className="grid lg:grid-cols-[1.6fr_1fr] gap-4 mb-6">
      <div className={`${box} border-2 border-[var(--accent)]/25`}>
        <p className="text-[17px] font-bold">💬 Your idea</p>
        <p className="text-2 text-[13px] mb-3">Write it the way you&apos;d say it. AI writes a version that fits each network; you approve before anything posts.</p>
        <textarea
          ref={ref}
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          onPaste={(e) => {
            const fs = Array.from(e.clipboardData.files);
            if (fs.length) { e.preventDefault(); void addFiles(fs); }
          }}
          rows={3}
          placeholder="e.g. Post about the Kilkenny apartments for young couples, fun tone, close to the beach"
          className="w-full rounded-xl border surface-3 px-3 py-2.5 text-[16px] sm:text-[15px] outline-none focus:border-[var(--accent)]"
        />
        {(photos.length > 0 || uploading > 0) && (
          <div className="flex flex-wrap gap-2.5 mt-3">
            {photos.map((u, i) => (
              <div key={u} className="relative w-24 h-[72px] rounded-lg bg-cover bg-center" style={{ backgroundImage: `url(${u})` }}>
                <button type="button" aria-label="Remove photo" onClick={() => setPhotos((p) => p.filter((x) => x !== u))} className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-[#111827] text-white text-[11px] flex items-center justify-center">✕</button>
                {i === 0 && <span className="absolute bottom-1 left-1 bg-white text-[10px] font-semibold px-1.5 rounded">Main</span>}
              </div>
            ))}
            {Array.from({ length: uploading }).map((_, i) => (
              <div key={`u${i}`} className="w-24 h-[72px] rounded-lg surface-3 animate-pulse flex items-center justify-center text-[11px] text-2">Uploading…</div>
            ))}
          </div>
        )}
        {photos.length + uploading < 4 && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); void addFiles(Array.from(e.dataTransfer.files)); }}
            onClick={() => fileRef.current?.click()}
            className="mt-2 cursor-pointer rounded-xl border-2 border-dashed border-[#c7cbe0] px-3 py-2 text-center text-[12.5px] text-2"
          >
            Drop or paste photos here · up to 4 · JPG, PNG, WebP
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { void addFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
        {upErr && <p className="mt-1 text-[12.5px] text-red-600">{upErr}</p>}
        {sourceUrl && (
          <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#eef3ff] text-[#0034C8] text-[12.5px] font-semibold px-3 py-1">
            🔗 Made from your {sourceUrl.startsWith("/blog/") ? "article" : "page"}: {sourceTitle}. Posts link back to it.
            <button type="button" onClick={() => { setSourceUrl(""); setSourceTitle(""); }} aria-label="Unlink" className="font-bold">✕</button>
          </p>
        )}
        <div className="flex flex-wrap gap-1.5 mt-2">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={photos.length + uploading >= 4} className="rounded-full bg-[#111827] text-white px-2.5 py-1 text-[12px] font-semibold disabled:opacity-40">📷 Add photo</button>
          {STARTERS.map((s) => (
            <button key={s} type="button" onClick={() => { setIdea(s.slice(3)); ref.current?.focus(); }} className="rounded-full surface-3 px-2.5 py-1 text-[12px] text-2 hover:text-[var(--text)]">
              {s.trim().replace(/:$/, "")}
            </button>
          ))}
        </div>

        <div className="mt-4">
          <p className="text-[11.5px] font-bold uppercase tracking-wide text-2 mb-1.5">Post to</p>
          <div className="flex flex-wrap gap-1.5">
            {NETS.map((n) => {
              const on = nets.includes(n.k);
              return (
                <button key={n.k} type="button" className={chip(on)} onClick={() => setNets((x) => (on ? x.filter((y) => y !== n.k) : [...x, n.k]))}>
                  <Dot net={n.k} />
                  {n.label}
                </button>
              );
            })}
          </div>
        </div>

        {more && (
          <div className="mt-4 grid sm:grid-cols-2 gap-4">
            <div>
              <p className="text-[11.5px] font-bold uppercase tracking-wide text-2 mb-1.5">Style</p>
              <div className="flex flex-wrap gap-1.5">
                {STYLES.map((s) => (
                  <button key={s.k} type="button" className={chip(style === s.k)} onClick={() => setStyle(s.k)}>{s.label}</button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-[11.5px] font-bold uppercase tracking-wide text-2 mb-1.5">Tone</p>
              <div className="flex flex-wrap gap-1.5">
                {TONES.map((s) => (
                  <button key={s.k} type="button" className={chip(tone === s.k)} onClick={() => setTone(s.k)}>{s.label}</button>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11.5px] font-bold uppercase tracking-wide text-2 mb-1.5">About a property (optional)</p>
              <select value={listingId} onChange={(e) => setListingId(e.target.value)} className="w-full rounded-lg border surface-3 px-2.5 py-2 text-[14px]">
                <option value="">None</option>
                {listings.map((l) => (
                  <option key={l.value} value={l.value}>{l.label}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button type="button" onClick={go} disabled={a.pending} className="rounded-lg bg-[var(--accent)] text-white font-semibold px-4 py-2 text-[14px] disabled:opacity-60">
            {a.pending ? "Writing the versions…" : "Create posts →"}
          </button>
          <button type="button" onClick={() => setMore((m) => !m)} className="rounded-lg border px-3 py-2 text-[13px] font-semibold text-[var(--accent)]">
            {more ? "Fewer options" : "Style, tone, property…"}
          </button>
          <span className="text-2 text-[12px]">Nothing posts until you approve it.</span>
        </div>
        {a.error && <p className="mt-2 text-[13px] text-[#b91c1c]">{a.error}</p>}
        {done != null && <p className="mt-2 text-[13px] text-[#15803d] font-semibold">✓ {done} version{done === 1 ? "" : "s"} ready below. Claude is designing the pictures now (about a minute).</p>}
      </div>

      <ContentPlan plan={plan} onUse={usePlan} />
    </div>
  );
}

const KIND = {
  blog: { label: "Your blog article", icon: "📝", color: "#0034C8", bg: "linear-gradient(135deg,#0034C8,#0A182E)", open: "Open article" },
  page: { label: "Your website page", icon: "🌐", color: "#15803d", bg: "linear-gradient(135deg,#15803d,#0A182E)", open: "Open page" },
  stock: { label: "New stock", icon: "🔑", color: "#c2410c", bg: "linear-gradient(135deg,#F2804F,#c2410c)", open: "Open listing" },
} as const;

/**
 * Your content plan (owner-approved preview, 2026-12-13): the agency's own articles,
 * pages and new stock with real Google figures, best chance first. One click writes
 * posts from it; one click makes it a task.
 */
function ContentPlan({ plan, onUse }: { plan: PlanItem[]; onUse: (p: PlanItem) => void }) {
  const [tab, setTab] = React.useState<"all" | "blog" | "page" | "stock" | "shared">("all");
  const [tasked, setTasked] = React.useState<Set<string>>(new Set());
  const last = React.useRef("");
  const t = useAction(createContentTask, { onSuccess: () => setTasked((s) => new Set(s).add(last.current)) });
  const top = Math.max(1, ...plan.map((p) => p.score));
  const shown = plan.filter((p) => (tab === "all" ? true : tab === "shared" ? !!p.sharedAt : p.kind === tab));
  const ago = (d: string) => {
    const n = Math.round((Date.now() - new Date(d).getTime()) / 86_400_000);
    return n <= 0 ? "today" : n === 1 ? "yesterday" : n < 14 ? `${n} days ago` : `${Math.round(n / 7)} weeks ago`;
  };
  return (
    <div className={box}>
      <p className="text-[16px] font-bold">📈 Your content plan</p>
      <p className="text-2 text-[12.5px] mb-3">Your own articles, pages and new stock. Google shows them, few people click. A post sends readers there. Best chance first.</p>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {(
          [
            ["all", "All"],
            ["blog", "Blog articles"],
            ["page", "Website pages"],
            ["stock", "New stock"],
            ["shared", "Already shared"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-full px-2.5 py-1 text-[12px] font-bold ${tab === k ? "bg-[#0A182E] text-white" : "surface-3 text-2"}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="space-y-2.5 max-h-[720px] overflow-y-auto pr-1">
        {!shown.length && <p className="text-2 text-[13px] text-center py-6">Nothing here yet.</p>}
        {shown.map((p) => {
          const k = KIND[p.kind];
          const key = p.url + (p.listingId ?? "");
          return (
            <div key={key} className="rounded-xl border p-3 grid grid-cols-[48px_1fr] gap-3">
              <div className="w-12 h-12 rounded-lg grid place-items-center text-[20px]" style={{ background: k.bg }}>{k.icon}</div>
              <div className="min-w-0">
                <p className="text-[10.5px] font-extrabold uppercase tracking-wide" style={{ color: k.color }}>{k.label}</p>
                <p className="text-[14.5px] font-extrabold leading-snug mt-0.5">{p.title}</p>
                <div className="flex flex-wrap gap-x-3 text-[12px] text-2 mt-1">
                  {p.kind === "stock" ? (
                    p.price && <span><b className="text-[var(--text)]">{p.price}</b></span>
                  ) : (
                    <>
                      <span><b className="text-[var(--text)]">{p.views.toLocaleString("en-AU")}</b> Google views</span>
                      {p.position != null && <span>Position <b className="text-[var(--text)]">{p.position}</b></span>}
                      <span><b className="text-[var(--text)]">{p.clicks}</b> click{p.clicks === 1 ? "" : "s"}</span>
                    </>
                  )}
                </div>
                <p className="text-[12px] surface-3 rounded-lg px-2 py-1.5 mt-2"><b className="text-[#0034C8]">Why now:</b> {p.why}</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <button type="button" onClick={() => onUse(p)} className="rounded-lg bg-[var(--accent)] text-white text-[12.5px] font-bold px-3 py-1.5">Create posts →</button>
                  <button
                    type="button"
                    disabled={tasked.has(key) || t.pending}
                    onClick={() => {
                      last.current = key;
                      t.run({ title: p.title, url: p.url, why: p.why, listingId: p.listingId });
                    }}
                    className="rounded-lg border text-[12.5px] font-bold px-2.5 py-1.5 disabled:opacity-60"
                  >
                    {tasked.has(key) ? "✓ Task added" : "+ Task"}
                  </button>
                  <a href={`https://www.ozirealty.com.au${p.url}`} target="_blank" rel="noreferrer" className="text-[12.5px] font-bold text-[#0034C8] px-1.5">{k.open} ↗</a>
                  <span className={`ml-auto text-[11px] font-bold rounded-full px-2 py-0.5 ${p.sharedAt ? "bg-[#ecfdf3] text-[#15803d]" : "bg-[#fff7ed] text-[#c2410c]"}`}>
                    {p.sharedAt ? `Shared ${ago(p.sharedAt)}` : "Never shared"}
                  </span>
                </div>
                <div className="h-1 rounded-full surface-3 mt-2 overflow-hidden">
                  <div className="h-full bg-[#0034C8]" style={{ width: `${Math.max(8, Math.round((p.score / top) * 100))}%` }} />
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {t.error && <p className="mt-2 text-[12.5px] text-[#b91c1c]">{t.error}</p>}
      <p className="text-3 text-[11px] mt-2">Google figures: last 28 days. The bar shows how much a post could help.</p>
    </div>
  );
}

/** The picture area: a branded card with the headline until real images are wired. */
function Visual({ style, headline, net }: { style: string | null; headline: string | null; net: string }) {
  const bg =
    style === "big_number" ? "linear-gradient(135deg,#ff6a3d,#7b2ff7)"
    : style === "poll" ? "linear-gradient(180deg,#0f766e 50%,#f59e0b 50%)"
    : style === "celebration" ? "#1f2a44"
    : style === "notebook" ? "repeating-linear-gradient(#fdfaf3 0 22px,#cfe0f2 22px 23px)"
    : style === "suburb" ? "radial-gradient(circle,#ffffff 0 35%,#e8f4ff 36%)"
    : "linear-gradient(135deg,#1f2a44,#3b4f7d)";
  const dark = style === "notebook" || style === "suburb";
  const ratio = net === "instagram" ? "aspect-[4/5]" : net === "linkedin" ? "aspect-square" : net === "google_business" ? "aspect-[4/3]" : "aspect-[1.91/1]";
  return (
    <div className={`${ratio} w-full grid place-items-center p-3 text-center`} style={{ background: bg }}>
      <span className={`font-extrabold leading-tight text-[15px] ${dark ? "text-[#1f2a44]" : "text-white"} ${style === "celebration" ? "text-[#c9a24a]" : ""}`} style={style === "notebook" ? { fontFamily: "'Segoe Print','Comic Sans MS',cursive" } : undefined}>
        {headline || "—"}
      </span>
    </div>
  );
}

/**
 * The picture Claude designed (2026-12-13), with New design / Change photo. While it is
 * being drawn the branded card stands in, with a "Designing…" badge.
 */
function PostImage({ p, style, headline, locked }: { p: GroupView["posts"][number]; style: string | null; headline: string | null; locked: boolean }) {
  const [picking, setPicking] = React.useState(false);
  const redo = useAction(redesignSocialImage);
  const photo = useAction(setSocialPhoto, { onSuccess: () => setPicking(false) });
  const busy = p.imageStatus === "designing" || redo.pending || photo.pending;
  return (
    <div className="relative">
      {p.imageUrl && !busy ? (
        <a href={p.imageUrl} target="_blank" rel="noreferrer" title="Open full size">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.imageUrl} alt={headline ?? "Post image"} className="block w-full h-auto" />
        </a>
      ) : (
        <div className={busy ? "opacity-60" : ""}>
          <Visual style={style} headline={headline} net={p.network} />
        </div>
      )}
      {busy && (
        <span className="absolute top-2 left-2 rounded-full bg-white/95 text-[#14213d] text-[11.5px] font-bold px-2.5 py-1 shadow animate-pulse">🎨 Claude is designing…</span>
      )}
      {p.imageStatus === "failed" && !busy && (
        <span className="absolute top-2 left-2 rounded-full bg-[#fef2f2] text-[#b91c1c] text-[11.5px] font-bold px-2.5 py-1 shadow">Design failed, try New design</span>
      )}
      {!locked && (
        <div className="flex gap-1.5 px-2 pt-2">
          <button type="button" disabled={busy} onClick={() => redo.run({ id: p.id, keepPhoto: true })} className="flex-1 rounded-md border text-[12px] font-semibold py-1 hover:surface-3 disabled:opacity-50">
            ✨ New design
          </button>
          <button type="button" disabled={busy} onClick={() => setPicking(true)} className="flex-1 rounded-md border text-[12px] font-semibold py-1 hover:surface-3 disabled:opacity-50">
            🖼 Change photo
          </button>
        </div>
      )}
      {(redo.error || photo.error) && <p className="px-2 pt-1 text-[12px] text-[#b91c1c]">{redo.error || photo.error}</p>}
      {picking && (
        <PhotoPicker
          api="/api/social-photos"
          title="Photo for this post"
          blurb="Free photos from Pixabay and Pexels. Pick one and Claude designs the post around it."
          initial={photoQuery(p.imageIdea ?? headline ?? "house")}
          onClose={() => setPicking(false)}
          onPick={(r) => photo.run({ id: p.id, url: r.url, credit: r.credit })}
        />
      )}
    </div>
  );
}

export type GroupView = {
  groupId: string;
  idea: string;
  style: string | null;
  approvedAt: string | null;
  scheduledFor: string | null;
  posts: {
    id: string;
    network: string;
    headline: string | null;
    body: string;
    imageIdea: string | null;
    imageUrl: string | null;
    imageStatus: string | null;
    imageCredit: string | null;
    status?: string;
    publishedUrl?: string | null;
    publishError?: string | null;
    dueAt?: string | null;
    publishedAt?: string | null;
  }[];
};

function Version({ p, style, locked }: { p: GroupView["posts"][number]; style: string | null; locked: boolean }) {
  const [edit, setEdit] = React.useState(false);
  const [h, setH] = React.useState(p.headline ?? "");
  const [b, setB] = React.useState(p.body);
  const a = useAction(editSocialVersion, { onSuccess: () => setEdit(false) });
  const label = NETS.find((n) => n.k === p.network)?.label ?? p.network;
  return (
    <div className="rounded-xl border overflow-hidden flex flex-col">
      <div className="flex items-center gap-1.5 px-2.5 py-1.5 text-[12px] font-bold border-b">
        <Dot net={p.network} />
        {label}
        {!locked && !edit && (
          <button type="button" onClick={() => setEdit(true)} className="ml-auto text-[11.5px] font-semibold text-[var(--accent)]">Edit</button>
        )}
      </div>
      <PostState p={p} />
      <PostImage p={p} style={style} headline={edit ? h : p.headline} locked={locked} />
      {edit ? (
        <div className="p-2 space-y-1.5">
          <input value={h} onChange={(e) => setH(e.target.value)} maxLength={120} placeholder="Text on the picture" className="w-full rounded-md border surface-3 px-2 py-1 text-[16px] sm:text-[13px]" />
          <textarea value={b} onChange={(e) => setB(e.target.value)} rows={7} className="w-full rounded-md border surface-3 px-2 py-1 text-[16px] sm:text-[13px]" />
          <div className="flex gap-1.5">
            <button type="button" disabled={a.pending} onClick={() => a.run({ id: p.id, headline: h, body: b })} className="rounded-md bg-[var(--accent)] text-white text-[12.5px] font-semibold px-3 py-1">Save</button>
            <button type="button" onClick={() => { setEdit(false); setH(p.headline ?? ""); setB(p.body); }} className="rounded-md border text-[12.5px] px-3 py-1">Cancel</button>
          </div>
          {a.error && <p className="text-[12px] text-[#b91c1c]">{a.error}</p>}
        </div>
      ) : (
        <div className="p-2.5 text-[12.5px] leading-relaxed whitespace-pre-line">
          {p.body}
          {p.imageCredit && <p className="text-3 text-[11px] mt-2">Photo: {p.imageCredit}</p>}
        </div>
      )}
    </div>
  );
}

export function DraftGroup({ g }: { g: GroupView }) {
  const [when, setWhen] = React.useState("best");
  const [at, setAt] = React.useState("");
  const a = useAction(decideSocialGroup);
  const approved = !!g.approvedAt;
  // While any picture is being drawn, look again every 6 s (up to 4 minutes).
  const router = useRouter();
  const designing = g.posts.some((p) => p.imageStatus === "designing");
  React.useEffect(() => {
    if (!designing) return;
    let n = 0;
    const t = setInterval(() => {
      if (++n > 40) return clearInterval(t);
      router.refresh();
    }, 6000);
    return () => clearInterval(t);
  }, [designing, router]);
  // A version due within the hour (or posting): look again every minute, so it turns
  // into "Posted" without reloading (2026-12-15).
  const dueSoon = g.posts.some((p) => p.status === "posting" || (p.dueAt && new Date(p.dueAt).getTime() - Date.now() < 3600_000 && p.status === "draft"));
  React.useEffect(() => {
    if (!dueSoon) return;
    const t = setInterval(() => router.refresh(), 60_000);
    return () => clearInterval(t);
  }, [dueSoon, router]);
  return (
    <div className={`${box} mb-4`}>
      <div className="flex flex-wrap items-start gap-2 mb-3">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold">{g.idea}</p>
          <p className="text-2 text-[12px]">
            {g.posts.length} version{g.posts.length === 1 ? "" : "s"}
            {g.style ? ` · style: ${g.style.replace("_", " ")}` : ""}
            {approved && (g.scheduledFor ? ` · approved for ${new Date(g.scheduledFor).toLocaleString("en-AU", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : " · approved, best time")}
          </p>
        </div>
        {approved && <span className="rounded-full bg-[#ecfdf3] text-[#15803d] text-[11.5px] font-bold px-2.5 py-1">✓ Approved</span>}
      </div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {g.posts.map((p) => (
          <Version key={p.id} p={p} style={g.style} locked={approved} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {approved ? (
          <button type="button" disabled={a.pending} onClick={() => a.run({ groupId: g.groupId, decision: "unapprove" })} className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold">Take back approval</button>
        ) : (
          <>
            <select value={when} onChange={(e) => setWhen(e.target.value)} className="rounded-lg border surface-3 px-2 py-1.5 text-[13px]">
              <option value="best">Post at the best time for each network</option>
              <option value="at">Pick a date and time…</option>
            </select>
            {when === "at" && <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="rounded-lg border surface-3 px-2 py-1.5 text-[13px]" />}
            <button
              type="button"
              disabled={a.pending || (when === "at" && !at)}
              onClick={() => a.run({ groupId: g.groupId, decision: "approve", scheduledFor: when === "at" && at ? new Date(at).toISOString() : undefined })}
              className="rounded-lg bg-[var(--accent)] text-white px-3.5 py-1.5 text-[13px] font-semibold disabled:opacity-60"
            >
              Approve all
            </button>
            <button type="button" disabled={a.pending} onClick={() => a.run({ groupId: g.groupId, decision: "skip" })} className="rounded-lg border px-3 py-1.5 text-[13px] font-semibold text-2">Skip</button>
          </>
        )}
      </div>
      {a.error && <p className="mt-2 text-[13px] text-[#b91c1c]">{a.error}</p>}
    </div>
  );
}

/** Posted / posting / why it did not post (publishing, 2026-12-13). */
function PostState({ p }: { p: GroupView["posts"][number] }) {
  const retry = useAction(retrySocialPost);
  if (p.status === "published")
    return (
      <div className="px-2.5 py-1.5 text-[12px] font-bold bg-[#ecfdf3] text-[#15803d] flex items-center gap-2">
        ✓ Posted{p.publishedAt ? ` ${whenText(p.publishedAt)}` : ""}
        {p.publishedUrl && (
          <a href={p.publishedUrl} target="_blank" rel="noreferrer" className="ml-auto underline">View post ↗</a>
        )}
      </div>
    );
  if (p.dueAt && !p.publishError && p.status === "draft")
    return (
      <div className="px-2.5 py-1.5 text-[12px] font-bold bg-[#eef3ff] text-[#0034C8] flex items-center gap-2">
        🕒 Goes out {whenText(p.dueAt)}
        <span className="ml-auto font-semibold opacity-80">{inText(p.dueAt)}</span>
      </div>
    );
  if (p.status === "posting") return <div className="px-2.5 py-1.5 text-[12px] font-bold bg-[#eef3ff] text-[#0034C8] animate-pulse">Posting now…</div>;
  if (p.publishError)
    return (
      <div className="px-2.5 py-1.5 text-[12px] bg-[#fef2f2] text-[#b91c1c]">
        <b>Not posted:</b> {p.publishError}
        <button type="button" disabled={retry.pending} onClick={() => retry.run({ id: p.id })} className="ml-2 font-bold underline">
          Try again
        </button>
      </div>
    );
  return null;
}
