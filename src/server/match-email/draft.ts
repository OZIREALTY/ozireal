import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { withTenant } from "@/db";
import {
  approvalItems,
  campaignRecipients,
  campaigns,
  contacts,
  listings,
  matches,
  type EmailCard,
} from "@/db/schema";
import { checkConsent } from "@/server/outbound/gate";
import { runTask, TaskOutputError } from "@/server/ai/run-task";
import { ClaudeError } from "@/server/ai/claude";
import { loadPrompt } from "@/server/ai/prompts";
import { clientProfiles, propertyProfile } from "@/server/audience/profile";
import { emailCardSchema } from "./card";

/**
 * Draft one matched-buyer email (2026-11-12): the job DraftMatchEmail, one per
 * campaign_recipients row.
 *
 * Reads the person (their wants, their brief, why they matched) and the property (only
 * its public facts and the agent's own price wording), asks the model for a personal
 * email, validates it (runTask + Zod, §9), and files it in the approval queue. Nothing is
 * sent here: the agent approves, and consent is checked again at the send (rules 1, 2).
 *
 * Idempotent: a recipient that already has a draft is skipped.
 */

const draftSchema = z.object({
  subject: z.preprocess((v) => String(v ?? "").slice(0, 120), z.string().min(3)),
  body: z.preprocess((v) => String(v ?? "").slice(0, 3000), z.string().min(20)),
  reviewNote: z.preprocess((v) => (v == null || v === "" ? null : String(v).slice(0, 200)), z.string().nullable()),
  card: emailCardSchema,
  /** Several properties (2026-11-24): one card per property, in the order given. */
  cards: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(emailCardSchema)).default([]),
});

/** Everything a draft needs, read and consent-checked. null = nothing to draft. */
export async function prepareDraft(tenantId: string, recipientId: string) {
  const ctx = await withTenant(tenantId, async (tx) => {
    const [r] = await tx
      .select({
        id: campaignRecipients.id,
        contactId: campaignRecipients.contactId,
        approvalItemId: campaignRecipients.approvalItemId,
        campaignId: campaigns.id,
        propertyId: campaigns.propertyId,
        listingId: campaigns.listingId,
        campaignStatus: campaigns.status,
        segment: campaigns.segment,
      })
      .from(campaignRecipients)
      .innerJoin(campaigns, eq(campaigns.id, campaignRecipients.campaignId))
      .where(eq(campaignRecipients.id, recipientId))
      .limit(1);
    if (!r || r.approvalItemId || r.campaignStatus === "cancelled") return null;
    const brief = composeBrief(r.segment);
    // A matched-buyer email is always about a property; a composed one may be general.
    if (!r.propertyId && !brief) return null;

    const gate = await checkConsent(tx, r.contactId, "email");
    if (!gate.allowed) {
      await tx.update(campaignRecipients).set({ blockedReason: gate.reason }).where(eq(campaignRecipients.id, r.id));
      return null;
    }

    const [person] = await tx
      .select({ firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.emailRaw })
      .from(contacts)
      .where(eq(contacts.id, r.contactId))
      .limit(1);
    if (!person?.email) {
      await tx.update(campaignRecipients).set({ blockedReason: "No email address on file." }).where(eq(campaignRecipients.id, r.id));
      return null;
    }

    const extra = await extraHomes(tx, brief?.listingIds ?? [], r.listingId);
    const facts = await draftFacts(tx, r.contactId, r.propertyId, extra.map((e) => e.propertyId));
    return { r, gate, person, brief, extra, ...facts };
  });
  if (!ctx || !ctx.profile || (ctx.r.propertyId && !ctx.property)) return null;
  const { r, gate, person, brief, extra } = ctx;
  const request = draftRequest({ firstName: person.firstName, ...ctx, profile: ctx.profile, brief });
  const prompt = loadPrompt(brief ? COMPOSE_PROMPT : "match-email.v6");
  return { r, gate, brief, extra, request, prompt };
}
type Prepared = NonNullable<Awaited<ReturnType<typeof prepareDraft>>>;

export async function draftMatchEmail(tenantId: string, recipientId: string) {
  const prep = await prepareDraft(tenantId, recipientId);
  if (!prep) return { skipped: true };
  const { r, brief, request, prompt } = prep;
  try {
    const { data, generationId } = await runTask(draftSchema, {
      task: brief ? "campaign-email" : "match-email",
      model: "sonnet",
      output: "structured",
      system: [{ text: prompt.text, cache: true }],
      messages: [{ role: "user", content: request }],
      maxTokens: 8000,
      effort: "low",
      tenantId,
      entity: { type: "campaign_recipient", id: r.id },
      promptVersion: prompt.version,
    });

    await fileDraft(tenantId, prep, data, generationId);
    return { drafted: true };
  } catch (e) {
    if (e instanceof ClaudeError && e.retryable) throw e;
    const reason =
      e instanceof TaskOutputError ? "The AI's draft could not be read. Try drafting again." : `Drafting failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`;
    await blockRecipient(tenantId, r.id, reason);
    return { failed: true };
  }
}

async function blockRecipient(tenantId: string, id: string, reason: string) {
  await withTenant(tenantId, (tx) => tx.update(campaignRecipients).set({ blockedReason: reason }).where(eq(campaignRecipients.id, id)));
}

/** File a validated draft in the approval queue (idempotent). */
async function fileDraft(tenantId: string, prep: Prepared, data: z.infer<typeof draftSchema>, generationId: string) {
  const { r, gate, extra } = prep;
    await withTenant(tenantId, async (tx) => {
      // Re-check idempotency inside the write: two runs must not file two drafts.
      const [now] = await tx
        .select({ a: campaignRecipients.approvalItemId })
        .from(campaignRecipients)
        .where(eq(campaignRecipients.id, r.id))
        .for("update");
      if (now?.a) return;
      const [item] = await tx
        .insert(approvalItems)
        .values({
          tenantId,
          kind: "email",
          status: "pending",
          contactId: r.contactId,
          listingId: r.listingId,
          campaignId: r.campaignId,
          draftSubject: data.subject,
          draftBody: data.body,
          reviewNote: data.reviewNote,
          card: cardsFor(data, extra.map((e) => e.listingId)),
          consentAtDraft: gate.consentStatus,
          consentCheckedAt: new Date(),
          aiGenerationId: generationId,
          model: "sonnet",
        })
        .returning({ id: approvalItems.id });
      await tx.update(campaignRecipients).set({ approvalItemId: item.id }).where(eq(campaignRecipients.id, r.id));
      await tx
        .update(campaigns)
        .set({ status: "in_approval" })
        .where(and(eq(campaigns.id, r.campaignId), inArray(campaigns.status, ["draft"])));
    });
}

/** The composer's brief (Campaigns, 2026-11-20): what the email is about, and its tone. */
export const COMPOSE_PROMPT = "campaign-email.v4";
export const TONES = ["warm", "short", "investor"] as const;
export type ComposeBrief = { tone: (typeof TONES)[number]; note: string; listingIds: string[] };
export function composeBrief(segment: unknown): ComposeBrief | null {
  if (!segment || typeof segment !== "object" || (segment as { kind?: unknown }).kind !== "compose") return null;
  const s = segment as { tone?: unknown; note?: unknown; listingIds?: unknown };
  const tone = TONES.includes(s.tone as ComposeBrief["tone"]) ? (s.tone as ComposeBrief["tone"]) : "warm";
  const listingIds = Array.isArray(s.listingIds) ? s.listingIds.filter((x): x is string => typeof x === "string").slice(0, MAX_HOMES) : [];
  return { tone, note: typeof s.note === "string" ? s.note.slice(0, 6000) : "", listingIds };
}

type Tx = Parameters<Parameters<typeof withTenant>[1]>[0];

/** What the model reads about the person and (when there is one) the property. */
export async function draftFacts(tx: Tx, contactId: string, propertyId: string | null, extraPropertyIds: string[] = []) {
  const [match] = propertyId
    ? await tx
        .select({ score: matches.score, reason: matches.reason })
        .from(matches)
        .where(and(eq(matches.propertyId, propertyId), eq(matches.contactId, contactId)))
        .limit(1)
    : [];
  const [profile] = await clientProfiles(tx, [contactId], { enquiries: 6, enquiryChars: 700 });
  const property = propertyId ? await propertyProfile(tx, propertyId) : null;
  const others: { text: string }[] = [];
  for (const id of extraPropertyIds) {
    const p = await propertyProfile(tx, id);
    if (p) others.push(p);
  }
  return { match, profile, property, others };
}

/** At most this many properties in one email (owner, 2026-11-24). */
export const MAX_HOMES = 5;

/** The listings after the first, with their properties, in the order chosen. Gone ones are skipped. */
export async function extraHomes(tx: Tx, listingIds: string[], first: string | null) {
  const ids = listingIds.filter((id) => id !== first);
  if (!ids.length) return [];
  const rows = await tx
    .select({ listingId: listings.id, propertyId: listings.propertyId })
    .from(listings)
    .where(inArray(listings.id, ids));
  return ids.map((id) => rows.find((r) => r.listingId === id)).filter((r): r is { listingId: string; propertyId: string } => !!r);
}

/** The stored card: the first property's card, with the rest under more. */
export function cardsFor(data: z.infer<typeof draftSchema>, extraListingIds: string[]): EmailCard | null {
  if (!extraListingIds.length) return data.card ?? data.cards[0] ?? null;
  const cards = data.cards.length ? data.cards : data.card ? [data.card] : [];
  const first = cards[0] ?? { title: "", urgency: null, advantages: [] };
  const more = extraListingIds.map((listingId, i) => {
    const c = cards[i + 1] ?? { title: "", urgency: null, advantages: [] };
    return { listingId, title: c.title, urgency: c.urgency, advantages: c.advantages };
  });
  return { ...first, more };
}

export function draftRequest(o: {
  firstName: string | null;
  profile: { text: string };
  match?: { score: number; reason: string } | null;
  property: { text: string } | null;
  others?: { text: string }[];
  brief: ComposeBrief | null;
}) {
  const several = !!o.property && !!o.others?.length;
  return [
    o.brief ? `ESI'S BRIEF (tone: ${o.brief.tone})\n${o.brief.note || "(no brief: write about the property)"}\n` : null,
    "THE CLIENT",
    `First name: ${o.firstName || "there"}`,
    o.profile.text,
    o.match ? `\nWhy they were picked (fit ${o.match.score.toFixed(2)}): ${o.match.reason}` : null,
    "",
    several
      ? `THERE ARE ${1 + o.others!.length} PROPERTIES: write about each of them, in this order, and return "cards" (one per property, same order) with "card" null.`
      : o.property ? "THE PROPERTY" : "THERE IS NO PROPERTY: this is a general message, so card must be null.",
    several
      ? [o.property!, ...o.others!].map((p, i) => `PROPERTY ${i + 1}\n${p.text}`).join("\n\n")
      : o.property ? o.property.text : null,
  ]
    .filter((x) => x !== null)
    .join("\n");
}

export { draftSchema };

/**
 * A whole campaign through the Batch API (AI cost, 2026-12-15): half price, drafts land in
 * minutes instead of seconds. Same prompt, model and checks as a live draft; every result
 * is logged (rule 7) and validated (§9). Small campaigns, anything the batch could not
 * draft, and any failure fall back to the live one-at-a-time path, so nobody is lost.
 * The batch id is kept on the job, so a worker restart resumes polling instead of paying twice.
 */
const BATCH_MIN = 6;
/** Drafts per Anthropic batch. Each chunk is its own batch, so a failure costs one chunk's retry, not the campaign. */
const BATCH_CHUNK = 200;
export async function draftCampaignBatch(
  tenantId: string,
  campaignId: string,
  job: { data: { batchId?: string; batchIds?: string[] }; attemptsMade: number; updateData(d: unknown): Promise<void> },
) {
  const { createBatch, getBatch, getBatchResults } = await import("@/server/ai/batch");
  const { recordGeneration } = await import("@/server/ai/claude");
  const { enqueue } = await import("@/server/jobs/queues");
  const { extractJson } = await import("@/server/ai/run-task");
  const { isNull } = await import("drizzle-orm");
  const { getLlmConfig } = await import("@/server/ai/config");
  const writingModel = (await getLlmConfig(tenantId)).writingModel;

  const ids = await withTenant(tenantId, (tx) =>
    tx
      .select({ id: campaignRecipients.id })
      .from(campaignRecipients)
      .where(and(eq(campaignRecipients.campaignId, campaignId), isNull(campaignRecipients.approvalItemId), isNull(campaignRecipients.blockedReason))),
  ).then((r) => r.map((x) => x.id));
  const live = async (left: string[]) => {
    for (const id of left) await enqueue("DraftMatchEmail", { tenantId, entityId: id });
    return { live: left.length };
  };
  // Older jobs carry a single batchId; treat it as a one-chunk list.
  const batchIds: string[] = job.data.batchIds ?? (job.data.batchId ? [job.data.batchId] : []);
  if (ids.length < BATCH_MIN && !batchIds.length) return live(ids);

  const preps = new Map<string, Prepared>();
  for (const id of ids) {
    const p = await prepareDraft(tenantId, id);
    if (p) preps.set(id, p);
  }
  try {
    if (!batchIds.length) {
      if (!preps.size) return { drafted: 0 };
      const all = [...preps.entries()];
      for (let i = 0; i < all.length; i += BATCH_CHUNK) {
        const b = await createBatch(
          tenantId,
          all.slice(i, i + BATCH_CHUNK).map(([id, p]) => ({
            customId: id,
            model: "sonnet" as const,
            output: "structured" as const,
            system: [{ text: p.prompt.text, cache: true }],
            messages: [{ role: "user" as const, content: p.request }],
            maxTokens: 8000,
            effort: "low" as const,
          })),
        );
        // Saved after each chunk, so a retry never resubmits a chunk that already went out.
        batchIds.push(b.id);
        await job.updateData({ ...(job.data as object), batchIds, batchId: undefined });
      }
    }
    let drafted = 0;
    for (const batchId of batchIds) {
      const started = Date.now();
      let st = await getBatch(batchId);
      while (st.processingStatus !== "ended") {
        if (Date.now() - started > 24 * 3600_000) throw new Error("batch took too long");
        await new Promise((r) => setTimeout(r, 30_000));
        st = await getBatch(batchId);
      }
      const results = st.resultsUrl ? await getBatchResults(st.resultsUrl) : [];
      for (const res of results) {
        const p = preps.get(res.customId);
        if (!p || !res.succeeded || !res.text || !res.usage) continue;
        const call = { tenantId, task: p.brief ? "campaign-email" : "match-email", model: "sonnet" as const, entity: { type: "campaign_recipient", id: p.r.id }, promptVersion: p.prompt.version };
        const json = extractJson(res.text);
        const parsed = json === null ? null : draftSchema.safeParse(json);
        const genId = await recordGeneration(
          call,
          { model: writingModel, usage: res.usage, latencyMs: 0, succeeded: !!parsed?.success, ...(parsed?.success ? {} : { rawResponse: res.text.slice(0, 20_000) }) },
          0.5,
        );
        if (!parsed?.success) continue;
        await fileDraft(tenantId, p, parsed.data, genId);
        preps.delete(res.customId);
        drafted++;
      }
    }
    const left = await live([...preps.keys()]);
    return { drafted, ...left };
  } catch (e) {
    // A blip while a batch is running: retry the job, which resumes the same batches.
    if (batchIds.length && job.attemptsMade < 3) throw e;
    console.error("[campaign batch] falling back to live drafts:", e instanceof Error ? e.message : e);
    return live([...preps.keys()]);
  }
}
