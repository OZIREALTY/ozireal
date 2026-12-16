import type { ImapFlow, MessageStructureObject } from "imapflow";
import { withTenant } from "@/db";
import { auditLog } from "@/db/schema";
import { getSecret } from "@/server/secrets";

/**
 * Read-only access to the agency Gmail for the Assistant (owner-approved 2026-12-16:
 * full inbox, message history and attachments, read ONLY when the owner asks).
 *
 * Nothing is copied into the CRM: each call searches or opens live over IMAP, using
 * the same app password the reply check uses, and returns text to the model. The
 * mailbox is opened read-only, so nothing is marked read, moved or deleted. Every
 * look-up writes an audit row saying what was read. Anything the Assistant learns
 * here still reaches a contact record only through the normal confirm cards (rule 5).
 */
const GMAIL_USER = process.env.GMAIL_USER ?? "admin@ozirealty.com.au";
const MAX_BODY = 12_000;
const MAX_ATTACHMENT_TEXT = 20_000;
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

async function withMailbox<T>(tenantId: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const pass = await getSecret(tenantId, "GMAIL_APP_PASSWORD").catch(() => null);
  if (!pass) throw new Error("Gmail is not connected: no app password is saved (Settings → Credentials).");
  const { ImapFlow } = await import("imapflow");
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user: GMAIL_USER, pass: pass.replace(/\s+/g, "") },
    logger: false,
  });
  await client.connect();
  try {
    // "All Mail" holds inbox, sent and archived alike; its name is localised, its flag is not.
    const boxes = await client.list();
    const all = boxes.find((b) => b.specialUse === "\\All")?.path ?? "INBOX";
    const lock = await client.getMailboxLock(all, { readonly: true });
    try {
      return await fn(client);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => null);
  }
}

async function audit(tenantId: string, action: string, target: string, metadata: Record<string, unknown>) {
  await withTenant(tenantId, (tx) =>
    tx.insert(auditLog).values({ tenantId, actorLabel: "Assistant (Gmail read-only)", kind: "edit", action, target: target.slice(0, 300), metadata }),
  ).catch(() => null);
}

type Att = { part: string; filename: string; type: string; size: number };

function attachmentsOf(node: MessageStructureObject | undefined, out: Att[] = []): Att[] {
  if (!node) return out;
  const filename = node.dispositionParameters?.filename ?? node.parameters?.name;
  if (filename && node.part && (node.disposition === "attachment" || !node.type.startsWith("text/"))) {
    out.push({ part: node.part, filename, type: node.type, size: node.size ?? 0 });
  }
  for (const c of node.childNodes ?? []) attachmentsOf(c, out);
  return out;
}

const addr = (a?: { name?: string; address?: string }[]) =>
  (a ?? []).map((x) => (x.name ? `${x.name} <${x.address}>` : x.address ?? "")).join(", ");

export type MailSummary = {
  id: string;
  threadId: string | null;
  date: string | null;
  from: string;
  to: string;
  subject: string;
  attachments: { part: string; filename: string; type: string; sizeKb: number }[];
};

/** Gmail search syntax, exactly as in the Gmail search box. Newest first. */
export async function searchMail(tenantId: string, query: string, limit = 15): Promise<MailSummary[]> {
  const rows = await withMailbox(tenantId, async (c) => {
    const uids = (await c.search({ gmraw: query || "in:anywhere" } as import("imapflow").SearchObject, { uid: true })) || [];
    const pick = uids.slice(-limit).reverse();
    if (!pick.length) return [];
    const out: MailSummary[] = [];
    for await (const m of c.fetch(pick, { uid: true, envelope: true, bodyStructure: true, threadId: true }, { uid: true })) {
      out.push({
        id: String(m.uid),
        threadId: m.threadId ?? null,
        date: m.envelope?.date ? new Date(m.envelope.date).toISOString() : null,
        from: addr(m.envelope?.from),
        to: addr(m.envelope?.to),
        subject: m.envelope?.subject ?? "",
        attachments: attachmentsOf(m.bodyStructure).map((a) => ({ part: a.part, filename: a.filename, type: a.type, sizeKb: Math.round(a.size / 1024) })),
      });
    }
    return out.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  });
  await audit(tenantId, "Searched Gmail", query || "(all mail)", { results: rows.length });
  return rows;
}

async function readOne(c: ImapFlow, uid: string) {
  const { simpleParser } = await import("mailparser");
  const m = await c.fetchOne(uid, { uid: true, source: true, threadId: true, bodyStructure: true }, { uid: true });
  if (!m || !m.source) return null;
  const p = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true });
  const text = (p.text ?? "").replace(/\n{3,}/g, "\n\n").trim();
  return {
    id: uid,
    threadId: m.threadId ?? null,
    date: p.date?.toISOString() ?? null,
    from: p.from?.text ?? "",
    to: Array.isArray(p.to) ? p.to.map((t) => t.text).join(", ") : p.to?.text ?? "",
    cc: Array.isArray(p.cc) ? p.cc.map((t) => t.text).join(", ") : p.cc?.text ?? "",
    subject: p.subject ?? "",
    text: text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}\n…(cut short)` : text,
    attachments: attachmentsOf(m.bodyStructure).map((a) => ({ part: a.part, filename: a.filename, type: a.type, sizeKb: Math.round(a.size / 1024) })),
  };
}

export async function readMessage(tenantId: string, id: string) {
  const msg = await withMailbox(tenantId, (c) => readOne(c, id));
  if (msg) await audit(tenantId, "Read a Gmail message", msg.subject || "(no subject)", { uid: id, from: msg.from });
  return msg;
}

/** Every message in one conversation, oldest first (bodies trimmed to keep it readable). */
export async function readThread(tenantId: string, threadId: string) {
  const msgs = await withMailbox(tenantId, async (c) => {
    const uids = ((await c.search({ threadId }, { uid: true })) || []).slice(-20);
    const out = [];
    for (const u of uids) {
      const m = await readOne(c, String(u));
      if (m) out.push({ ...m, text: m.text.length > 4000 ? `${m.text.slice(0, 4000)}\n…(cut short)` : m.text });
    }
    return out.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  });
  await audit(tenantId, "Read a Gmail conversation", msgs[0]?.subject || threadId, { threadId, messages: msgs.length });
  return msgs;
}

/** Opens one attachment and returns its text (PDF, Word, plain text). Images and others: name and size only. */
export async function readAttachment(tenantId: string, id: string, part: string) {
  const res = await withMailbox(tenantId, async (c) => {
    const m = await c.fetchOne(id, { uid: true, bodyStructure: true }, { uid: true });
    const att = m ? attachmentsOf(m.bodyStructure).find((a) => a.part === part) : undefined;
    if (!att) return { error: "No attachment with that part number on that message." };
    if (att.size > MAX_ATTACHMENT_BYTES) return { filename: att.filename, error: "The file is too large to open here (over 15 MB)." };
    const name = att.filename.toLowerCase();
    const kind = att.type === "application/pdf" || name.endsWith(".pdf")
      ? "pdf"
      : name.endsWith(".docx")
        ? "docx"
        : att.type.startsWith("text/") || /\.(txt|csv|md)$/.test(name)
          ? "text"
          : null;
    if (!kind) return { filename: att.filename, type: att.type, note: "This kind of file cannot be read as text (only PDF, Word .docx and text files)." };
    const { content } = await c.download(id, part, { uid: true });
    const chunks: Buffer[] = [];
    for await (const ch of content) chunks.push(Buffer.from(ch as Buffer));
    const { extractText } = await import("@/server/knowledge");
    const text = (await extractText({ name: att.filename, kind, base64: Buffer.concat(chunks).toString("base64") })).trim();
    return {
      filename: att.filename,
      type: att.type,
      text: text.length > MAX_ATTACHMENT_TEXT ? `${text.slice(0, MAX_ATTACHMENT_TEXT)}\n…(cut short)` : text || "(no readable text — possibly a scanned image)",
    };
  });
  await audit(tenantId, "Opened a Gmail attachment", "filename" in res && res.filename ? res.filename : `message ${id}`, { uid: id, part });
  return res;
}

export type RecentMail = {
  messageId: string;
  threadId: string | null;
  date: Date | null;
  fromName: string;
  fromEmail: string;
  subject: string;
  starred: boolean;
  labels: string[];
  attachments: string[];
  text: string;
};

/**
 * Mail for the weekly inbox scan (owner-approved 2026-12-16): each Gmail search is run,
 * results merged by Message-ID, bodies trimmed. `skip` holds Message-IDs already looked
 * at, so a message is opened at most once. One audit row for the whole scan.
 */
export async function recentMail(tenantId: string, queries: string[], skip: Set<string>, max = 80): Promise<RecentMail[]> {
  const out = new Map<string, RecentMail>();
  await withMailbox(tenantId, async (c) => {
    const { simpleParser } = await import("mailparser");
    const uids = new Set<number>();
    for (const q of queries) for (const u of ((await c.search({ gmraw: q } as import("imapflow").SearchObject, { uid: true })) || [])) uids.add(u);
    const pick = [...uids].sort((a, b) => b - a).slice(0, max * 2);
    if (!pick.length) return;
    const heads: { uid: number; messageId: string; starred: boolean; labels: string[]; threadId: string | null }[] = [];
    for await (const m of c.fetch(pick, { uid: true, envelope: true, flags: true, labels: true, threadId: true }, { uid: true })) {
      const id = m.envelope?.messageId?.trim();
      if (!id || skip.has(id)) continue;
      heads.push({
        uid: m.uid,
        messageId: id,
        starred: m.flags?.has("\\Flagged") ?? false,
        labels: [...(m.labels ?? [])].filter((l) => !l.startsWith("\\")),
        threadId: m.threadId ?? null,
      });
    }
    for (const h of heads.slice(0, max)) {
      const m = await c.fetchOne(String(h.uid), { uid: true, source: true }, { uid: true });
      if (!m || !m.source) continue;
      const p = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true });
      const from = p.from?.value?.[0];
      out.set(h.messageId, {
        messageId: h.messageId,
        threadId: h.threadId,
        date: p.date ?? null,
        fromName: from?.name ?? "",
        fromEmail: (from?.address ?? "").toLowerCase(),
        subject: p.subject ?? "",
        starred: h.starred,
        labels: h.labels,
        attachments: (p.attachments ?? []).map((a) => a.filename ?? "").filter(Boolean),
        text: (p.text ?? "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 1500),
      });
    }
  });
  await audit(tenantId, "Weekly inbox scan read Gmail", `${out.size} new email${out.size === 1 ? "" : "s"}`, { queries });
  return [...out.values()];
}
