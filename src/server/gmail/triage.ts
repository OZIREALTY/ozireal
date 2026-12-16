import { z } from "zod";
import { and, inArray, isNull } from "drizzle-orm";
import { db, withTenant } from "@/db";
import { contacts, inboxBlockedSenders, inboxItems, tenants } from "@/db/schema";
import { getSecret } from "@/server/secrets";

/**
 * Weekly inbox scan (owner-approved 2026-12-16, weekly not daily). Reads the last
 * week's new mail and starred mail from the agency Gmail, asks Haiku which emails are
 * a business opportunity, a deadline or a task, and stores suggestions in inbox_items.
 * The dashboard shows them; only the owner's click turns one into a task or contact
 * (rule 5). Every email is judged once: irrelevant ones are kept as relevant=false so
 * they are never sent to the model again.
 */
const OWN = (process.env.GMAIL_USER ?? "admin@ozirealty.com.au").toLowerCase();
const QUERIES = [
  "in:inbox newer_than:8d -category:promotions -category:social -category:forums -category:updates -from:me",
  "is:starred newer_than:30d",
];
const BATCH = 10;

const out = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      relevant: z.boolean(),
      kind: z.enum(["opportunity", "task", "deadline", "flagged"]).nullable(),
      priority: z.enum(["high", "normal"]).catch("normal"),
      title: z.string().max(200).catch(""),
      reason: z.string().max(400).catch(""),
      due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().catch(null),
    }),
  ),
});

export type InboxScanResult = { at: string; read: number; found: number; error: string | null };
const statusKey = (t: string) => `ozirealty:inbox-scan:${t}`;

export async function scanAllInboxes() {
  const res: Record<string, InboxScanResult> = {};
  for (const t of await db.select({ id: tenants.id }).from(tenants)) {
    if (!(await getSecret(t.id, "GMAIL_APP_PASSWORD").catch(() => null))) continue;
    res[t.id] = await scanInbox(t.id);
  }
  return res;
}

export async function scanInbox(tenantId: string): Promise<InboxScanResult> {
  const r: InboxScanResult = { at: new Date().toISOString(), read: 0, found: 0, error: null };
  try {
    const [seen, blocked] = await withTenant(tenantId, (tx) =>
      Promise.all([tx.select({ id: inboxItems.messageId }).from(inboxItems), tx.select({ email: inboxBlockedSenders.email }).from(inboxBlockedSenders)]),
    );
    const block = new Set(blocked.map((b) => b.email));
    const { recentMail } = await import("./mailbox");
    const mail = (await recentMail(tenantId, QUERIES, new Set(seen.map((s) => s.id)))).filter((m) => m.fromEmail !== OWN && !block.has(m.fromEmail));
    r.read = mail.length;
    if (mail.length) {
      const emails = [...new Set(mail.map((m) => m.fromEmail).filter(Boolean))];
      const known = emails.length
        ? await withTenant(tenantId, (tx) =>
            tx
              .select({ id: contacts.id, email: contacts.emailNormalised, first: contacts.firstName, last: contacts.lastName })
              .from(contacts)
              .where(and(inArray(contacts.emailNormalised, emails), isNull(contacts.tombstonedAt), isNull(contacts.mergedIntoId))),
          )
        : [];
      const byEmail = new Map(known.map((k) => [k.email ?? "", k]));
      const { runTask } = await import("@/server/ai/run-task");
      const { loadPrompt } = await import("@/server/ai/prompts");
      const prompt = loadPrompt("inbox-triage.v1");
      const today = new Date().toISOString().slice(0, 10);
      for (let i = 0; i < mail.length; i += BATCH) {
        const batch = mail.slice(i, i + BATCH);
        let items: z.infer<typeof out>["items"] = [];
        try {
          const { data } = await runTask(out, {
            task: "inbox-triage",
            model: "haiku",
            output: "structured",
            tenantId,
            entity: { type: "inbox_scan", id: tenantId },
            promptVersion: prompt.version,
            system: [{ text: prompt.text }],
            maxTokens: 2500,
            messages: [
              {
                role: "user",
                content: JSON.stringify({
                  today,
                  emails: batch.map((m, j) => {
                    const k = byEmail.get(m.fromEmail);
                    return {
                      id: String(j),
                      from: m.fromName ? `${m.fromName} <${m.fromEmail}>` : m.fromEmail,
                      date: m.date?.toISOString() ?? null,
                      subject: m.subject,
                      starred: m.starred,
                      labels: m.labels,
                      inCrm: k ? `${k.first} ${k.last}`.trim() : null,
                      attachments: m.attachments,
                      text: m.text,
                    };
                  }),
                }),
              },
            ],
          });
          items = data.items;
        } catch {
          continue; // this batch is retried next week; nothing is stored for it
        }
        const byId = new Map(items.map((it) => [it.id, it]));
        await withTenant(tenantId, async (tx) => {
          for (const [j, m] of batch.entries()) {
            const it = byId.get(String(j));
            if (!it) continue;
            const relevant = it.relevant || m.starred;
            if (relevant) r.found++;
            await tx
              .insert(inboxItems)
              .values({
                tenantId,
                messageId: m.messageId,
                threadId: m.threadId,
                receivedAt: m.date,
                fromName: m.fromName.slice(0, 200),
                fromEmail: m.fromEmail.slice(0, 200),
                subject: m.subject.slice(0, 300),
                relevant,
                kind: relevant ? (it.kind ?? "flagged") : null,
                priority: it.priority,
                title: it.title || m.subject.slice(0, 120),
                reason: it.reason,
                dueDate: it.due,
                starred: m.starred,
                attachments: m.attachments.slice(0, 10).map((a) => a.slice(0, 120)),
                contactId: byEmail.get(m.fromEmail)?.id ?? null,
              })
              .onConflictDoNothing();
          }
        });
      }
    }
  } catch (e) {
    r.error = e instanceof Error ? e.message.slice(0, 300) : "The inbox scan failed.";
  }
  try {
    const { getConnection } = await import("@/server/jobs/queues");
    await getConnection().set(statusKey(tenantId), JSON.stringify(r));
  } catch {
    /* status is a convenience */
  }
  return r;
}

export async function lastInboxScan(tenantId: string): Promise<InboxScanResult | null> {
  try {
    const { getConnection } = await import("@/server/jobs/queues");
    const v = await getConnection().get(statusKey(tenantId));
    return v ? (JSON.parse(v) as InboxScanResult) : null;
  } catch {
    return null;
  }
}

