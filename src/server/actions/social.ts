"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { and, eq, isNotNull } from "drizzle-orm";
import { randomUUID } from "crypto";
import { defineAction, ActionError } from "./action";
import { blogPosts, listings, properties, socialPosts, suburbs, tasks } from "@/db/schema";
import { pageTitle } from "@/server/queries/social";
import { runTask } from "@/server/ai/run-task";
import { loadPrompt } from "@/server/ai/prompts";
import { enqueue } from "@/server/jobs/queues";
import sharp from "sharp";
import { mediaBytes } from "@/server/social/design";

/**
 * Social Media hub (owner, 2026-12-10). One idea in Esi's words becomes one version per
 * network, each written to fit that network. Everything lands as a draft: rule 1 (§3) —
 * a human approves before anything posts, and there is no posting path in this file.
 * Approving only marks a version ready; publishing waits for a connected network.
 */

const NETWORKS = ["instagram", "facebook", "linkedin", "google_business"] as const;
const STYLES = ["auto", "big_number", "poll", "celebration", "notebook", "suburb"] as const;
const TONES = ["friendly", "professional", "fun", "urgent"] as const;

const outSchema = z.object({
  style: z.string().max(40),
  posts: z
    .array(
      z.object({
        network: z.enum(NETWORKS),
        headline: z.string().max(120),
        body: z.string().min(1).max(3000),
        // Graphic-only styles (big number, poll) may leave it empty.
        imageIdea: z.string().max(600).nullish().transform((v) => v ?? ""),
      }),
    )
    .min(1)
    .max(4),
});

export const createSocialIdea = defineAction({
  input: z.object({
    idea: z.string().trim().min(5, "Write the idea in a sentence or two.").max(2000),
    networks: z.array(z.enum(NETWORKS)).min(1, "Pick at least one network."),
    style: z.enum(STYLES).default("auto"),
    tone: z.enum(TONES).default("friendly"),
    listingId: z.string().uuid().optional(),
    /** One of the agency's own pages (content plan): /blog/slug or a site path. */
    sourceUrl: z.string().regex(/^\/[a-z0-9\/-]{0,200}$/).optional(),
    /** Esi's own photos, uploaded via /api/social-uploads. First = main. */
    photos: z.array(z.string().regex(/^\/media\/t\/[0-9a-f-]{36}\/b\/[0-9a-f-]{36}\.jpg$/)).max(4).default([]),
  }),
  async handler(input, ctx) {
    if (input.photos.some((u) => !u.startsWith(`/media/t/${ctx.tenantId}/`))) throw new ActionError("That photo is not yours.");
    // The writer sees small copies, so the words match what the photos show.
    const seen: string[] = [];
    for (const u of input.photos) {
      const b = await mediaBytes(u).catch(() => null);
      if (b) seen.push((await sharp(b).resize(640, 640, { fit: "inside" }).jpeg({ quality: 70 }).toBuffer()).toString("base64"));
    }
    const source = input.sourceUrl ? await sourceFacts(ctx.tx, input.sourceUrl) : null;
    let property: Record<string, unknown> | null = null;
    if (input.listingId) {
      const [p] = await ctx.tx
        .select({
          suburb: suburbs.name,
          projectName: listings.projectName,
          priceDisplay: listings.priceDisplay,
          listingType: listings.listingType,
          status: listings.status,
          headline: listings.publicHeadline,
          copy: listings.publicCopy,
          beds: properties.beds,
          baths: properties.baths,
          parking: properties.parking,
          floorM2: properties.floorAreaSqm,
          landM2: properties.landAreaSqm,
          type: properties.propertyType,
          slug: listings.slug,
          section: listings.websiteSection,
        })
        .from(listings)
        .innerJoin(properties, eq(properties.id, listings.propertyId))
        .leftJoin(suburbs, eq(suburbs.id, properties.suburbId))
        .where(eq(listings.id, input.listingId))
        .limit(1);
      if (!p) throw new ActionError("That property is no longer in your stock.");
      // No street address goes to the writer: posts name the suburb only.
      property = { ...p, copy: p.copy?.slice(0, 1500) ?? null };
    }

    const prompt = loadPrompt("social-post.v2");
    const { data } = await runTask(outSchema, {
      task: "social-post-draft",
      model: "sonnet",
      output: "structured",
      system: [{ text: prompt.text, cache: true }],
      messages: [
        {
          role: "user",
          content: [
            ...seen.map((data) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } })),
            {
              type: "text" as const,
              text: (seen.length ? `Esi attached ${seen.length} photo(s) above; they will be the picture. Write so the words fit what they show, and never claim more than they show.\n\n` : "") +
                JSON.stringify({
            idea: input.idea,
            networks: input.networks,
            tone: input.tone,
            style: input.style,
            property,
            source,
            today: new Date().toISOString().slice(0, 10),
          }),
            },
          ],
        },
      ],
      maxTokens: 6000,
      effort: "low",
      tenantId: ctx.tenantId,
      ...(input.listingId ? { entity: { type: "listing", id: input.listingId } } : {}),
      promptVersion: prompt.version,
    });

    const groupId = randomUUID();
    const wanted = new Set(input.networks);
    const rows = data.posts.filter((p) => wanted.has(p.network));
    if (!rows.length) throw new ActionError("The AI did not return any posts. Try again.");
    const made = await ctx.tx.insert(socialPosts).values(
      rows.map((p, i) => ({
        tenantId: ctx.tenantId,
        network: p.network,
        status: "draft" as const,
        body: p.body,
        headline: p.headline,
        imageIdea: p.imageIdea,
        listingId: input.listingId ?? null,
        groupId,
        idea: input.idea,
        style: data.style,
        tone: input.tone,
        imageStatus: "designing",
        ...(input.photos.length ? { photoUrl: input.photos[i % input.photos.length], imageCredit: "Your photo" } : {}),
        sourceUrl: input.sourceUrl ?? null,
      })),
    ).returning({ id: socialPosts.id });
    // Claude designs each picture in the background (2026-12-13); the page polls.
    ctx.afterCommit(async () => {
      for (const m of made) await enqueue("DesignSocialImage", { tenantId: ctx.tenantId, entityId: m.id });
    });
    await ctx.audit({
      kind: "edit",
      action: "Drafted social posts",
      target: input.idea.slice(0, 80),
      entityType: "social_post",
      entityId: groupId,
    });
    revalidatePath("/content");
    return { groupId, count: rows.length };
  },
});

export const editSocialVersion = defineAction({
  input: z.object({
    id: z.string().uuid(),
    headline: z.string().trim().max(120),
    body: z.string().trim().min(1, "The post needs some text.").max(3000),
  }),
  async handler(input, ctx) {
    const [old] = await ctx.tx.select({ headline: socialPosts.headline }).from(socialPosts).where(eq(socialPosts.id, input.id)).limit(1);
    // New words on the picture mean a new picture.
    const redraw = !!old && (old.headline ?? "") !== input.headline;
    const [r] = await ctx.tx
      .update(socialPosts)
      .set({ headline: input.headline, body: input.body, ...(redraw ? { imageStatus: "designing" } : {}) })
      .where(and(eq(socialPosts.id, input.id), eq(socialPosts.status, "draft")))
      .returning({ id: socialPosts.id });
    if (!r) throw new ActionError("That post has already moved on and can't be edited.");
    if (redraw) ctx.afterCommit(() => enqueue("DesignSocialImage", { tenantId: ctx.tenantId, entityId: input.id }));
    revalidatePath("/content");
    return { ok: true };
  },
});

/** Approve (ready to post when a network is connected), or skip, a whole idea. */
export const decideSocialGroup = defineAction({
  input: z.object({
    groupId: z.string().uuid(),
    decision: z.enum(["approve", "skip", "unapprove"]),
    scheduledFor: z.string().datetime().optional(),
  }),
  async handler(input, ctx) {
    const where = and(eq(socialPosts.groupId, input.groupId), eq(socialPosts.status, "draft"));
    if (input.decision === "skip") {
      await ctx.tx.update(socialPosts).set({ status: "archived" }).where(where);
    } else if (input.decision === "approve") {
      await ctx.tx
        .update(socialPosts)
        .set({ approvedAt: new Date(), scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null })
        .where(where);
    } else {
      await ctx.tx.update(socialPosts).set({ approvedAt: null, scheduledFor: null, publishError: null }).where(where);
    }
    await ctx.audit({
      kind: "edit",
      action: input.decision === "approve" ? "Approved social posts" : input.decision === "skip" ? "Skipped social posts" : "Took back approval of social posts",
      target: input.groupId,
      entityType: "social_post",
      entityId: input.groupId,
    });
    revalidatePath("/content");
    return { ok: true };
  },
});

/** "New design": Claude draws a different picture; keepPhoto=false also finds a new photo. */
export const redesignSocialImage = defineAction({
  input: z.object({ id: z.string().uuid(), keepPhoto: z.boolean().default(true) }),
  async handler(input, ctx) {
    const [r] = await ctx.tx
      .update(socialPosts)
      .set({ imageStatus: "designing", ...(input.keepPhoto ? {} : { photoUrl: null, imageCredit: null }) })
      .where(and(eq(socialPosts.id, input.id), eq(socialPosts.status, "draft")))
      .returning({ id: socialPosts.id });
    if (!r) throw new ActionError("That post has already moved on.");
    ctx.afterCommit(() => enqueue("DesignSocialImage", { tenantId: ctx.tenantId, entityId: input.id }));
    revalidatePath("/content");
    return { ok: true };
  },
});

/** "Change photo": a stock photo already copied to our storage by /api/social-photos. */
export const setSocialPhoto = defineAction({
  input: z.object({
    id: z.string().uuid(),
    url: z.string().regex(/^\/media\/t\/[0-9a-f-]{36}\/b\/[0-9a-f-]{36}\.(jpg|png|webp)$/),
    credit: z.string().max(120),
  }),
  async handler(input, ctx) {
    const [r] = await ctx.tx
      .update(socialPosts)
      .set({ photoUrl: input.url, imageCredit: input.credit, imageStatus: "designing" })
      .where(and(eq(socialPosts.id, input.id), eq(socialPosts.status, "draft")))
      .returning({ id: socialPosts.id });
    if (!r) throw new ActionError("That post has already moved on.");
    ctx.afterCommit(() => enqueue("DesignSocialImage", { tenantId: ctx.tenantId, entityId: input.id }));
    revalidatePath("/content");
    return { ok: true };
  },
});

/** What the writer needs to know about one of the agency's own pages. */
type Tx = Parameters<Parameters<typeof defineAction>[0]["handler"]>[1]["tx"];
async function sourceFacts(tx: Tx, url: string) {
  const m = url.match(/^\/blog\/([a-z0-9-]+)$/);
  if (m) {
    const [b] = await tx
      .select({ title: blogPosts.title, description: blogPosts.description, search: blogPosts.targetSearch, blocks: blogPosts.blocks })
      .from(blogPosts)
      .where(eq(blogPosts.slug, m[1]))
      .limit(1);
    if (b) {
      // The article's own words, trimmed: enough for the writer to pick the best point.
      const text = JSON.stringify(b.blocks ?? []).replace(/<[^>]+>/g, " ").replace(/\\n/g, " ").replace(/\s+/g, " ").slice(0, 4000);
      return { url, kind: "blog", title: b.title, summary: `${b.description}\n\n${text}`, search: b.search };
    }
  }
  return { url, kind: "page", title: pageTitle(url), summary: "", search: null };
}

/** Content plan → one task (owner, 2026-12-13): "Share on social: <title>", due in 2 days. */
export const createContentTask = defineAction({
  input: z.object({
    title: z.string().trim().min(3).max(160),
    url: z.string().regex(/^\/[a-z0-9\/-]{0,200}$/),
    why: z.string().max(400).default(""),
    listingId: z.string().uuid().optional(),
  }),
  async handler(input, ctx) {
    const title = `Share on social: ${input.title}`.slice(0, 200);
    const [t] = await ctx.tx
      .insert(tasks)
      .values({
        tenantId: ctx.tenantId,
        listingId: input.listingId ?? null,
        title,
        details: `${input.why}\n\nhttps://www.ozirealty.com.au${input.url}\nOpen Social Media → Your content plan → Create posts from this.`.trim(),
        otherLabel: "Social Media",
        priority: 2,
        status: "open",
        dueAt: new Date(Date.now() + 2 * 86_400_000),
        sourceLabel: "Content plan",
        assignedToUserId: ctx.userId,
      })
      .returning({ id: tasks.id });
    await ctx.audit({ kind: "edit", action: "Created a task", target: title, entityType: "task", entityId: t.id });
    revalidatePath("/tasks");
    return { id: t.id };
  },
});

/** After a failed post: clear the reason so the next run (within 5 minutes) tries again. */
export const retrySocialPost = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    await ctx.tx
      .update(socialPosts)
      .set({ publishError: null })
      .where(and(eq(socialPosts.id, input.id), eq(socialPosts.status, "draft")));
    revalidatePath("/content");
    return { ok: true };
  },
});

/**
 * Waiting to go out (owner, 2026-12-15): one approved version. "now" posts it on the next
 * run (within 5 minutes); a date sets its time. It stays approved either way: approval is
 * what makes it postable, and this never approves anything.
 */
export const setSocialPostTime = defineAction({
  input: z.object({ id: z.string().uuid(), at: z.union([z.literal("now"), z.string().datetime()]) }),
  async handler(input, ctx) {
    const when = input.at === "now" ? new Date() : new Date(input.at);
    const [r] = await ctx.tx
      .update(socialPosts)
      .set({ scheduledFor: when, publishError: null })
      .where(and(eq(socialPosts.id, input.id), eq(socialPosts.status, "draft"), isNotNull(socialPosts.approvedAt)))
      .returning({ id: socialPosts.id });
    if (!r) throw new ActionError("That post is no longer waiting to go out.");
    await ctx.audit({ kind: "edit", action: input.at === "now" ? "Posted a social version now" : "Changed a social post time", target: input.id, entityType: "social_post", entityId: input.id });
    revalidatePath("/content");
    return { ok: true };
  },
});

/** Take back approval of one version: it returns to waiting for Esi's OK. */
export const unapproveSocialPost = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    const [r] = await ctx.tx
      .update(socialPosts)
      .set({ approvedAt: null, scheduledFor: null, publishError: null })
      .where(and(eq(socialPosts.id, input.id), eq(socialPosts.status, "draft")))
      .returning({ id: socialPosts.id });
    if (!r) throw new ActionError("That post has already gone out.");
    await ctx.audit({ kind: "edit", action: "Took back approval of a social version", target: input.id, entityType: "social_post", entityId: input.id });
    revalidatePath("/content");
    return { ok: true };
  },
});
