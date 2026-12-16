"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { defineAction, ActionError, normaliseEmail, type ActionContext } from "./action";
import { contacts, inboxItems, tasks } from "@/db/schema";
import { grantStandingConsent } from "@/server/consent/manual";

/**
 * The owner's decisions on the weekly inbox scan (owner-approved 2026-12-16). Every
 * write is a click: a suggestion becomes a task, a contact, or is ignored (rule 5).
 */

async function openItem(tx: ActionContext["tx"], id: string) {
  const [it] = await tx.select().from(inboxItems).where(and(eq(inboxItems.id, id), eq(inboxItems.status, "open"))).limit(1);
  if (!it) throw new ActionError("That suggestion was already handled.");
  return it;
}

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
    return { ok: true };
  },
});

/** Turn a suggestion into a task (linked to the sender when they are in the CRM). */
export const inboxToTask = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    const it = await openItem(ctx.tx, input.id);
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
        dueAt: it.dueDate ? new Date(`${it.dueDate}T09:00:00+10:30`) : null,
        sourceLabel: "From the weekly inbox scan",
        assignedToUserId: ctx.userId,
      })
      .returning({ id: tasks.id });
    await ctx.tx.update(inboxItems).set({ status: "done", taskId: t.id }).where(eq(inboxItems.id, it.id));
    await ctx.audit({ kind: "commit", action: "Made a task from an email", target: it.title || it.subject, entityType: "task", entityId: t.id });
    revalidatePath("/dashboard");
    revalidatePath("/tasks");
    return { taskId: t.id };
  },
});

/** Add the sender as a new contact (standing consent, as for every other way in). */
export const inboxToContact = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    const it = await openItem(ctx.tx, input.id);
    if (it.contactId) throw new ActionError("This person is already in the CRM.");
    const email = normaliseEmail(it.fromEmail);
    if (!email) throw new ActionError("This email has no usable sender address.");
    const [dup] = await ctx.tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.emailNormalised, email)).limit(1);
    let contactId = dup?.id;
    if (!contactId) {
      const { first, last } = splitName(it.fromName, it.fromEmail);
      const [c] = await ctx.tx
        .insert(contacts)
        .values({
          tenantId: ctx.tenantId,
          firstName: first,
          lastName: last,
          emailRaw: it.fromEmail,
          emailNormalised: email,
          sourceChannel: "manual",
          ownerUserId: ctx.userId,
        })
        .returning({ id: contacts.id });
      contactId = c.id;
      await grantStandingConsent(ctx.tx, { tenantId: ctx.tenantId, contactId });
    }
    await ctx.tx.update(inboxItems).set({ contactId }).where(eq(inboxItems.id, it.id));
    await ctx.audit({ kind: "commit", action: "Added a contact from an email", target: it.fromName || it.fromEmail, entityType: "contact", entityId: contactId });
    revalidatePath("/dashboard");
    revalidatePath("/contacts");
    return { contactId };
  },
});

export const inboxIgnore = defineAction({
  input: z.object({ id: z.string().uuid() }),
  async handler(input, ctx) {
    await ctx.tx.update(inboxItems).set({ status: "ignored" }).where(eq(inboxItems.id, input.id));
    revalidatePath("/dashboard");
    return { ok: true };
  },
});
