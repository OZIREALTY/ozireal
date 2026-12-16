"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { defineAction, ActionError, normaliseEmail, type ActionContext } from "./action";
import { contacts, inboxBlockedSenders, inboxItems, tasks } from "@/db/schema";
import { grantStandingConsent } from "@/server/consent/manual";

/**
 * The owner's decisions on the weekly inbox scan (owner-approved 2026-12-16, tab
 * preview approved the same day). Every write is a click: a suggestion becomes a task
 * or a contact, is snoozed, re-labelled or ignored (rule 5). Nothing here sends mail.
 */
const ids = z.array(z.string().uuid()).min(1).max(100);
const done = () => {
  revalidatePath("/dashboard");
};

function splitName(name: string, email: string) {
  const n = name.trim() || email.split("@")[0];
  const parts = n.split(/\s+/);
  if (parts.length === 1) return { first: parts[0].slice(0, 80), last: "" };
  return { first: parts.slice(0, -1).join(" ").slice(0, 80), last: parts[parts.length - 1].slice(0, 80) };
}

/** Check the inbox now instead of waiting for Monday. */
export const scanInboxNow = defineAction({
  input: z.object({}),
  async handler(_input, ctx) {
    const { enqueue } = await import("@/server/jobs/queues");
    if (!(await enqueue("InboxScan", { tenantId: ctx.tenantId, entityId: ctx.tenantId }))) {
      throw new ActionError("The background worker is not answering. Try again in a minute.");
    }
    return { ok: true, startedAt: new Date().toISOString() };
  },
});

async function makeTask(ctx: ActionContext, it: typeof inboxItems.$inferSelect) {
  const [t] = await ctx.tx
    .insert(tasks)
    .values({
      tenantId: ctx.tenantId,
      contactId: it.contactId,
      title: (it.title || it.subject || "Email to deal with").slice(0, 200),
      details: [`From: ${it.fromName ? `${it.fromName} <${it.fromEmail}>` : it.fromEmail}`, `Subject: ${it.subject}`, it.reason].filter(Boolean).join("\n"),
      otherLabel: it.contactId ? null : (it.fromName || it.fromEmail).slice(0, 120),
      priority: it.priority === "high" ? 1 : 2,
      status: "open",
      // 9 am Adelaide on the due date (ACDT, the season these suggestions are made in).
      dueAt: it.dueDate ? new Date(`${it.dueDate}T09:00:00+10:30`) : null,
      sourceLabel: "From the weekly inbox scan",
      assignedToUserId: ctx.userId,
    })
    .returning({ id: tasks.id });
  await ctx.tx.update(inboxItems).set({ status: "done", taskId: t.id, decidedAt: new Date(), snoozedUntil: null }).where(eq(inboxItems.id, it.id));
  return t.id;
}

/** One or many suggestions → tasks (linked to the sender when they are in the CRM). */
export const inboxToTasks = defineAction({
  input: z.object({ ids }),
  async handler(input, ctx) {
    const rows = await ctx.tx.select().from(inboxItems).where(and(inArray(inboxItems.id, input.ids), eq(inboxItems.status, "open")));
    if (!rows.length) throw new ActionError("Those suggestions were already handled.");
    for (const r of rows) await makeTask(ctx, r);
    await ctx.audit({ kind: "commit", action: "Made tasks from emails", target: `${rows.length} task${rows.length === 1 ? "" : "s"}`, entityType: "task" });
    done();
    revalidatePath("/tasks");
    return { made: rows.length };
  },
});

/** Add the sender as a new contact (standing consent, as for every other way in). */
export const inboxToContact = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    const [it] = await ctx.tx.select().from(inboxItems).where(eq(inboxItems.id, input.id)).limit(1);
    if (!it) throw new ActionError("That suggestion no longer exists.");
    if (it.contactId) throw new ActionError("This person is already in the CRM.");
    const email = normaliseEmail(it.fromEmail);
    if (!email) throw new ActionError("This email has no usable sender address.");
    const [dup] = await ctx.tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.emailNormalised, email)).limit(1);
    let contactId = dup?.id;
    if (!contactId) {
      const { first, last } = splitName(it.fromName, it.fromEmail);
      const [c] = await ctx.tx
        .insert(contacts)
        .values({ tenantId: ctx.tenantId, firstName: first, lastName: last, emailRaw: it.fromEmail, emailNormalised: email, sourceChannel: "manual", ownerUserId: ctx.userId })
        .returning({ id: contacts.id });
      contactId = c.id;
      await grantStandingConsent(ctx.tx, { tenantId: ctx.tenantId, contactId });
    }
    // Every suggestion from this sender now points at the contact.
    await ctx.tx.update(inboxItems).set({ contactId }).where(eq(inboxItems.fromEmail, it.fromEmail));
    await ctx.audit({ kind: "commit", action: "Added a contact from an email", target: it.fromName || it.fromEmail, entityType: "contact", entityId: contactId });
    done();
    revalidatePath("/contacts");
    return { contactId };
  },
});

/** Ignore, or bring back (undo / restore from the Ignored and Done views). */
export const inboxSetStatus = defineAction({
  input: z.object({ ids, status: z.enum(["open", "ignored"]) }),
  async handler(input, ctx) {
    await ctx.tx
      .update(inboxItems)
      .set({ status: input.status, decidedAt: input.status === "open" ? null : new Date(), snoozedUntil: null })
      .where(inArray(inboxItems.id, input.ids));
    done();
    return { ok: true };
  },
});

/** Hide until a time (null wakes it now). */
export const inboxSnooze = defineAction({
  input: z.object({ ids, until: z.union([z.coerce.date(), z.null()]) }),
  async handler(input, ctx) {
    await ctx.tx.update(inboxItems).set({ snoozedUntil: input.until }).where(inArray(inboxItems.id, input.ids));
    done();
    return { ok: true };
  },
});

/** Correct the AI: type and/or priority. */
export const inboxRelabel = defineAction({
  input: z.object({
    id: z.string().uuid(),
    kind: z.enum(["opportunity", "task", "deadline", "flagged"]).optional(),
    priority: z.enum(["high", "normal"]).optional(),
  }),
  async handler(input, ctx) {
    const patch: Partial<typeof inboxItems.$inferInsert> = {};
    if (input.kind) patch.kind = input.kind;
    if (input.priority) patch.priority = input.priority;
    if (!Object.keys(patch).length) return { ok: true };
    await ctx.tx.update(inboxItems).set(patch).where(eq(inboxItems.id, input.id));
    done();
    return { ok: true };
  },
});

/** Never suggest this sender again; their open suggestions are ignored. */
export const inboxBlockSender = defineAction({
  input: z.object({ email: z.string().trim().toLowerCase().email().max(200), undo: z.boolean().default(false) }),
  async handler(input, ctx) {
    if (input.undo) {
      await ctx.tx.delete(inboxBlockedSenders).where(eq(inboxBlockedSenders.email, input.email));
    } else {
      await ctx.tx.insert(inboxBlockedSenders).values({ tenantId: ctx.tenantId, email: input.email }).onConflictDoNothing();
      await ctx.tx
        .update(inboxItems)
        .set({ status: "ignored", decidedAt: new Date() })
        .where(and(eq(inboxItems.fromEmail, input.email), eq(inboxItems.status, "open")));
    }
    await ctx.audit({ kind: "edit", action: input.undo ? "Allowed an email sender again" : "Blocked an email sender from inbox suggestions", target: input.email });
    done();
    return { ok: true };
  },
});
