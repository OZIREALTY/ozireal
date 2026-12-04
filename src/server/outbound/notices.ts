import { and, eq } from "drizzle-orm";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { fromTemporaryCredentials } from "@aws-sdk/credential-providers";
import { withTenant } from "@/db";
import { contacts, interactions } from "@/db/schema";
import { env } from "@/env";
import { SOCIALS } from "@/components/public/agency";

/**
 * Automatic notices for a new website enquiry (owner's request, 2026-11-03).
 *
 *   1. An alert to the agency's inbox (NOTIFY_TO) with the enquiry in full.
 *   2. A fixed "we received your enquiry" reply to the sender.
 *
 * Neither is AI-drafted and neither is marketing: both are fixed templates sent
 * because the person just asked for something, which is why they do not go through
 * the approval queue (§3.1 covers AI drafts). Keep them that way — a promotional line
 * added to the reply turns it into a commercial message that needs consent and an
 * unsubscribe (§10). Plain text only, so nothing the visitor typed can become markup.
 *
 * Idempotent: the reply is recorded as an outbound interaction keyed `ack:<id>`, and a
 * retry that finds it stops. Sent through Amazon SES in the OziRealty AWS account from
 * mail.ozirealty.com.au (owner's choice, 2026-11-03, replacing Gmail). A send SES
 * refuses for good (sandbox, suppressed address) ends the job quietly, so the form
 * keeps working and the dead-letter view stays for real faults.
 */


/** The display name every notice is sent under (owner's request, 2026-11-03). */
const FROM_NAME = "Esi Dor | Ozi Realty";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** HTML signature under the receipt. Images are absolute: mail clients cannot resolve paths. */
export const SIGNATURE_HTML = `
<table cellpadding="0" cellspacing="0" style="margin-top:24px;border-top:2px solid #D84315;padding-top:16px;font-family:Arial,sans-serif;font-size:13px;color:#13254A">
  <tr>
    <td style="padding-right:16px;vertical-align:top">
      <img src="https://www.ozirealty.com.au/brand/esi-dor.jpg" alt="Esi Dor" width="72" height="72" style="border-radius:50%;display:block">
    </td>
    <td style="vertical-align:top;line-height:1.5">
      <strong style="font-size:15px">Esi Dor</strong><br>
      Director &amp; CEO, Ozi Realty<br>
      <a href="tel:1800400333" style="color:#0034C8;text-decoration:none">1800 400 333</a> &middot;
      <a href="tel:0422271293" style="color:#0034C8;text-decoration:none">0422 271 293</a><br>
      <a href="https://www.ozirealty.com.au" style="color:#0034C8;text-decoration:none">www.ozirealty.com.au</a><br>
      308 Prospect Rd, Prospect SA 5082 &middot; RLA 350628<br>
      ${SOCIALS.map((s) => `<a href="${s.href}" style="color:#D84315;text-decoration:none;font-weight:bold">${s.name}</a>`).join(" &middot; ")}<br>
      <table cellpadding="0" cellspacing="0" style="margin-top:10px"><tr>
        <td style="vertical-align:middle;padding-right:14px;border-right:1px solid #D7DCE5">
          <img src="https://www.ozirealty.com.au/brand/logo.png" alt="Ozi Realty" height="36" style="display:block">
        </td>
        <td style="vertical-align:middle;padding-left:14px;font-size:10px;color:#6B7280;line-height:1.2">
          <img src="https://www.ozirealty.com.au/brand/reisa-member.png" alt="REISA member" height="38" style="display:block">
          <span style="display:block;margin-top:2px">Member</span>
        </td>
      </tr></table>
    </td>
  </tr>
</table>`;

/** The verified sending address. The display name is the owner's (above). */
const FROM_ADDRESS = process.env.MAIL_FROM_ADDRESS ?? "noreply@mail.ozirealty.com.au";

/** Where enquiry alerts go: NOTIFY_TO, else the agency inbox named in .env.example. */
export const ALERT_TO = env.NOTIFY_TO ?? "admin@ozirealty.com.au";

/**
 * SES lives in the OziRealty AWS account (310792823958). While the web server still
 * runs in the older account it sends by assuming `ozirealty-ses-sender` there, named by
 * SES_ROLE_ARN. Once the server moves into that account, unset it and the instance's
 * own role sends.
 */
let ses: SESv2Client | null = null;
function client() {
  const roleArn = process.env.SES_ROLE_ARN;
  ses ??= new SESv2Client({
    region: env.AWS_REGION,
    ...(roleArn
      ? {
          credentials: fromTemporaryCredentials({
            params: { RoleArn: roleArn, RoleSessionName: "ozirealty-notices", DurationSeconds: 900 },
            clientConfig: { region: env.AWS_REGION },
          }),
        }
      : {}),
  });
  return ses;
}

/** The owner's signature, for other emails (the matched-buyer emails, 2026-11-12). */
export const EMAIL_SIGNATURE_HTML = SIGNATURE_HTML;

/**
 * A marketing email (approved in the queue, consent checked by the gate). Carries the
 * one-click List-Unsubscribe headers (RFC 8058) as well as the link in the body. Replies
 * go to the agency inbox, not the no-reply sender.
 */
export async function sendMarketingEmail(m: {
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  /** When given, and a Gmail app password is stored for the tenant, Google sends it. */
  tenantId?: string;
  /** Where a reply goes (the CRM reply inbox when switched on); else the agency inbox. */
  replyTo?: string;
}): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  if (m.tenantId) {
    const { getSecret } = await import("@/server/secrets");
    const pass = await getSecret(m.tenantId, "GMAIL_APP_PASSWORD").catch(() => null);
    if (pass) return sendViaGmail(m, pass.replace(/\s+/g, ""));
  }
  try {
    const oneClick = m.unsubscribeUrl.replace("/unsubscribe?", "/api/unsubscribe?");
    const r = await client().send(
      new SendEmailCommand({
        FromEmailAddress: `${FROM_NAME} <${FROM_ADDRESS}>`,
        Destination: { ToAddresses: [m.to] },
        ReplyToAddresses: [m.replyTo ?? ALERT_TO],
        Content: {
          Simple: {
            Subject: { Data: m.subject, Charset: "UTF-8" },
            Body: { Text: { Data: m.text, Charset: "UTF-8" }, Html: { Data: m.html, Charset: "UTF-8" } },
            Headers: [
              { Name: "List-Unsubscribe", Value: `<${oneClick}>` },
              { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
            ],
          },
        },
      }),
    );
    return { ok: true, id: r.MessageId ?? null };
  } catch (e) {
    const name = (e as { name?: string }).name ?? "Error";
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: `${name}: ${msg.slice(0, 200)}` };
  }
}

/**
 * Send through the agency's own Google Workspace mailbox (owner's choice, 2026-11-18,
 * while SES is still in the sandbox). Goes out from admin@ozirealty.com.au, lands in its
 * Sent folder, and is DKIM-signed by Google for ozirealty.com.au.
 */
const GMAIL_USER = process.env.GMAIL_USER ?? "admin@ozirealty.com.au";
async function sendViaGmail(
  m: { to: string; subject: string; text: string; html: string; unsubscribeUrl: string; replyTo?: string },
  pass: string,
): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  try {
    const { createTransport } = await import("nodemailer");
    const t = createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: GMAIL_USER, pass } });
    const oneClick = m.unsubscribeUrl.replace("/unsubscribe?", "/api/unsubscribe?");
    const info = await t.sendMail({
      from: { name: FROM_NAME, address: GMAIL_USER },
      to: m.to,
      ...(m.replyTo ? { replyTo: { name: FROM_NAME, address: m.replyTo } } : {}),
      subject: m.subject,
      text: m.text,
      html: m.html,
      headers: { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    return { ok: true, id: info.messageId ?? null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: /Invalid login|Username and Password not accepted|535/i.test(msg)
        ? "Google refused the Gmail app password. Create a new one and save it in Settings → Credentials."
        : `Gmail: ${msg.slice(0, 200)}`,
    };
  }
}

/** A refusal that will not change on retry: end the job instead of retrying it. */
class Refused extends Error {}

export async function sendPlain(to: string, subject: string, body: string, replyTo?: string, html?: string) {
  try {
    const r = await client().send(
      new SendEmailCommand({
        FromEmailAddress: `${FROM_NAME} <${FROM_ADDRESS}>`,
        Destination: { ToAddresses: [to] },
        ...(replyTo ? { ReplyToAddresses: [replyTo] } : {}),
        Content: {
          Simple: {
            Subject: { Data: subject, Charset: "UTF-8" },
            Body: {
              Text: { Data: body, Charset: "UTF-8" },
              ...(html ? { Html: { Data: html, Charset: "UTF-8" } } : {}),
            },
          },
        },
      }),
    );
    return r.MessageId ?? null;
  } catch (e) {
    const name = (e as { name?: string }).name ?? "";
    if (name === "MessageRejected" || name === "AccountSuspendedException" || name === "BadRequestException") {
      throw new Refused(name);
    }
    throw e;
  }
}

export async function notifyEnquiry(tenantId: string, interactionId: string) {
  const notifyTo = ALERT_TO;

  const loaded = await withTenant(tenantId, async (tx) => {
    const [row] = await tx
      .select({
        contactId: interactions.contactId,
        subject: interactions.subject,
        body: interactions.body,
        occurredAt: interactions.occurredAt,
        firstName: contacts.firstName,
        lastName: contacts.lastName,
        email: contacts.emailRaw,
        phone: contacts.phoneE164,
      })
      .from(interactions)
      .innerJoin(contacts, eq(contacts.id, interactions.contactId))
      .where(eq(interactions.id, interactionId))
      .limit(1);
    const [sent] = await tx
      .select({ id: interactions.id })
      .from(interactions)
      .where(and(eq(interactions.tenantId, tenantId), eq(interactions.messageId, `ack:${interactionId}`)))
      .limit(1);
    return { row, alreadySent: Boolean(sent) };
  });

  const { row, alreadySent } = loaded;
  if (!row) return { skipped: "interaction not found" };
  if (alreadySent) return { skipped: "already sent" };

  const name = [row.firstName, row.lastName].filter(Boolean).join(" ") || "Not given";

  try {
    await sendPlain(
      notifyTo,
      `New ${row.subject ?? "website enquiry"} from ${name}`,
      [
        `Name: ${name}`,
        `Email: ${row.email ?? "Not given"}`,
        `Phone: ${row.phone ?? "Not given"}`,
        `Received: ${row.occurredAt.toLocaleString("en-AU", { timeZone: "Australia/Adelaide" })}`,
        "",
        row.body?.trim() || "(no message)",
        "",
        "Open the contact in the CRM: https://crm.ozirealty.com.au/contacts/" + row.contactId,
      ].join("\n"),
      row.email ?? undefined,
    );
  } catch (e) {
    if (e instanceof Refused) return { skipped: `alert refused by SES: ${e.message}` };
    throw e;
  }

  // Every form alerts the agency; the free-book form gets no receipt (owner's request,
  // 2026-11-03). Its subject is "Website enquiry — Gift Book" (renamed from "Gift Party bundle" 2026-11-24; both match).
  const bookForm = /Gift (Book|Party bundle)$/.test(row.subject ?? "");
  if (!row.email) return { alerted: true, acknowledged: false };

  /**
   * The free-book form now gets the book (owner-approved, 2026-11-24): a designed
   * welcome email with a personal link that opens the book in the browser. Replaces
   * the "no receipt" rule of 2026-11-03 for that form. Same idempotency marker.
   */
  if (bookForm) {
    const { bookToken } = await import("@/server/book/book");
    const { bookEmailHtml, bookEmailSubject, bookEmailText } = await import("./book-email");
    const { unsubscribeUrl } = await import("./unsubscribe");
    const firstName = row.firstName?.trim() || "there";
    const token = bookToken(tenantId, row.contactId);
    const unsub = unsubscribeUrl(tenantId, row.contactId);
    const subject = bookEmailSubject();
    const text = bookEmailText({ firstName, token, unsubscribeUrl: unsub });
    const r = await sendMarketingEmail({
      to: row.email,
      subject,
      text,
      html: bookEmailHtml({ firstName, token, unsubscribeUrl: unsub, signatureHtml: SIGNATURE_HTML }),
      unsubscribeUrl: unsub,
    });
    if (!r.ok) {
      if (/MessageRejected|AccountSuspended|BadRequest/.test(r.error)) return { alerted: true, acknowledged: false, refused: r.error };
      throw new Error(`Book email failed: ${r.error}`);
    }
    await withTenant(tenantId, (tx) =>
      tx
        .insert(interactions)
        .values({
          tenantId,
          contactId: row.contactId,
          channel: "email",
          direction: "out",
          occurredAt: new Date(),
          subject,
          body: text,
          messageId: `ack:${interactionId}`,
          threadRef: r.id,
        })
        .onConflictDoNothing(),
    );
    return { alerted: true, acknowledged: true, book: true };
  }

  // Wording is the owner's, verbatim (2026-11-03).
  const first = row.firstName?.trim() || "there";
  const subject = `Thanks for getting in touch, ${first}`;
  const body = [
    `Hi ${first},`,
    "",
    "Thanks for reaching out to Ozi Realty. We’ve received your details and we’ll personally follow up with you within one business day.",
    "",
    "In the meantime, if your enquiry is time-sensitive, you’re welcome to call us on 1800 400 333 or 0422 271 293.",
    "",
    "Looking forward to helping you with your property goals.",
    "",
    "Warm regards,",
    "",
    "Esi Dor",
    "Director & CEO, Ozi Realty",
    "308 Prospect Rd, Prospect SA 5082",
    "RLA 350628",
    ...SOCIALS.map((s) => `${s.name}: ${s.href}`),
  ].join("\n");

  // HTML twin: the same paragraphs up to "Warm regards," then the graphic signature.
  const paras = body.split("\n\n").slice(0, 5);
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#13254A;line-height:1.6">` +
    paras.map((p) => `<p>${esc(p)}</p>`).join("") +
    SIGNATURE_HTML +
    `</div>`;

  let providerId: string | null;
  try {
    providerId = await sendPlain(row.email, subject, body, notifyTo, html);
  } catch (e) {
    if (e instanceof Refused) return { alerted: true, acknowledged: false, refused: e.message };
    throw e;
  }

  // The reply goes on the contact's record like any other touch (§4), and doubles as
  // the idempotency marker.
  await withTenant(tenantId, (tx) =>
    tx
      .insert(interactions)
      .values({
        tenantId,
        contactId: row.contactId,
        channel: "email",
        direction: "out",
        occurredAt: new Date(),
        subject,
        body,
        messageId: `ack:${interactionId}`,
        threadRef: providerId,
      })
      .onConflictDoNothing(),
  );

  return { alerted: true, acknowledged: true };
}

/**
 * A client's reply that came in through the CRM reply inbox, passed on to the agency
 * Gmail so it reads like any other email: Reply-To is the client, so answering it from
 * Gmail goes straight back to them. Sent by Google when the app password is stored
 * (works to any address); otherwise by SES to the agency inbox (allowed in the sandbox).
 */
export async function forwardReply(tenantId: string, o: { fromName: string; fromAddress: string; subject: string; text: string; html?: string | null }) {
  const subject = /^re:/i.test(o.subject) ? o.subject : `Re: ${o.subject}`;
  const { getSecret } = await import("@/server/secrets");
  const pass = await getSecret(tenantId, "GMAIL_APP_PASSWORD").catch(() => null);
  if (pass) {
    const { createTransport } = await import("nodemailer");
    const t = createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: GMAIL_USER, pass: pass.replace(/\s+/g, "") } });
    await t.sendMail({
      from: { name: `${o.fromName || o.fromAddress} via Ozi Realty CRM`, address: GMAIL_USER },
      to: ALERT_TO,
      replyTo: { name: o.fromName, address: o.fromAddress },
      subject,
      text: o.text,
      ...(o.html ? { html: o.html } : {}),
    });
    return;
  }
  await sendPlain(ALERT_TO, subject, `From: ${o.fromName} <${o.fromAddress}>

${o.text}`, o.fromAddress, o.html ?? undefined);
}
