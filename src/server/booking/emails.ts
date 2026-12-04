import { SIGNATURE_HTML } from "@/server/outbound/notices";
import { TZ } from "./slots";

/**
 * Designed booking emails (owner, 2026-12-05, approved preview). Table layout and inline
 * styles only, so Gmail, Outlook and Apple Mail all draw them the same. Everything a
 * person typed is escaped.
 */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const dayLine = (d: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);
const t12 = (d: Date) => new Intl.DateTimeFormat("en-AU", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace(/\s?([ap])\.?m\.?/i, " $1m").toLowerCase();

/** A short, topic-aware "how to prepare" line. */
function prepFor(topic: string) {
  const t = topic.toLowerCase();
  if (/apprais|sell|selling|business/.test(t)) return "have the property address handy, plus anything you've changed or improved, and the questions you'd like answered.";
  if (/buy|buyer|land|new home/.test(t)) return "jot down your budget, the suburbs you like, and what matters most in the home.";
  if (/rent|manag|lease/.test(t)) return "have the property address handy, and the rent and lease details if it's tenanted.";
  if (/invest|overseas|strategy/.test(t)) return "think about your budget, time frame and what you want the investment to do for you.";
  return "have any questions ready. No other preparation needed.";
}

function header(label: string) {
  return `<tr><td style="background:#13254A;padding:16px 24px"><table width="100%" cellpadding="0" cellspacing="0"><tr>
    <td style="color:#ffffff;font:800 17px Arial,sans-serif;letter-spacing:.04em">OZI <span style="color:#ff7043">REALTY</span></td>
    <td align="right" style="color:#c7cfdd;font:12px Arial,sans-serif">${esc(label)}</td></tr></table></td></tr>`;
}

function card(start: Date, end: Date, accent: string, rows: [string, string][]) {
  const mins = Math.round((end.getTime() - start.getTime()) / 60000);
  return `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e1e4ea;border-left:4px solid ${accent};border-radius:8px;margin:0 0 16px"><tr><td style="padding:14px 16px;font-family:Arial,sans-serif">
    <div style="font-size:12px;color:#7a6f60;text-transform:uppercase;letter-spacing:.06em;font-weight:bold">${esc(dayLine(start))}</div>
    <div style="font-size:22px;font-weight:800;color:#13254A;margin:4px 0 2px">${esc(t12(start))} – ${esc(t12(end))}</div>
    <div style="font-size:13px;color:#5B6478">Adelaide time · ${mins} minutes · Google Meet</div>
    <table cellpadding="0" cellspacing="0" style="font-size:14px;margin-top:10px;color:#13254A">${rows
      .map(([k, v]) => `<tr><td style="color:#7a6f60;padding:3px 14px 3px 0;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:3px 0;white-space:pre-wrap">${esc(v)}</td></tr>`)
      .join("")}</table>
  </td></tr></table>`;
}

const btn = (href: string, label: string, bg: string, fg = "#ffffff", border = bg) =>
  `<a href="${esc(href)}" style="display:inline-block;background:${bg};color:${fg};border:1px solid ${border};text-decoration:none;font:bold 13px Arial,sans-serif;padding:10px 14px;border-radius:8px;margin:0 6px 6px 0">${esc(label)}</a>`;

function shell(label: string, body: string, footer: string, signature = true) {
  return `<div style="background:#f4f5f7;padding:18px 0"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e1e4ea;border-radius:10px;overflow:hidden">
    ${header(label)}
    <tr><td style="padding:22px 24px 8px;font-family:Arial,sans-serif;color:#13254A">${body}</td></tr>
    ${signature ? `<tr><td style="padding:0 24px 8px">${SIGNATURE_HTML}</td></tr>` : ""}
    <tr><td style="background:#fafbfc;padding:12px 24px 16px;font:11px Arial,sans-serif;color:#8a90a0;text-align:center">${footer}</td></tr>
  </table></div>`;
}

const FOOT = "Ozi Realty · 308 Prospect Rd, Prospect SA 5082 · RLA 350 628";

export function visitorConfirmHtml(o: {
  firstName: string;
  start: Date;
  end: Date;
  topic: string;
  meet: string;
  gcal: string;
  outlook: string;
  cancelUrl: string;
  byAgent: boolean;
  note?: string;
}) {
  const lead = o.byAgent ? "I've set up a meeting with you. Here are the details." : "Thanks for booking a time with me. Here are the details.";
  return shell(
    o.byAgent ? "Your meeting with Esi" : "Your meeting is booked",
    `<p style="font-size:15px;margin:0 0 6px">Hi ${esc(o.firstName)},</p>
     <p style="font-size:15px;line-height:1.55;color:#3c475e;margin:0 0 16px">${lead}</p>
     ${card(o.start, o.end, "#D84315", [["Topic", o.topic], ["With", "Esi Dor, Ozi Realty"], ...(o.byAgent && o.note ? ([["Note", o.note]] as [string, string][]) : [])])}
     ${o.meet ? `<div style="text-align:center;padding:4px 0 10px"><a href="${esc(o.meet)}" style="display:inline-block;background:#1a73e8;color:#ffffff;font:bold 16px Arial,sans-serif;padding:14px 26px;border-radius:8px;text-decoration:none">&#9654; Join Google Meet</a>
       <div style="font-size:12px;color:#5B6478;margin-top:6px">${esc(o.meet)}</div></div>` : ""}
     <div style="text-align:center;margin:8px 0 4px">${btn(o.gcal, "Add to Google Calendar", "#ffffff", "#13254A", "#d6dbe4")}${btn(o.outlook, "Add to Outlook", "#ffffff", "#13254A", "#d6dbe4")}</div>
     <div style="background:#f7f8fa;border-radius:8px;padding:12px 16px;margin:14px 0;font-size:13.5px;line-height:1.6;color:#3c475e"><b style="color:#13254A">To make the most of it:</b> ${esc(prepFor(o.topic))}</div>
     <p style="text-align:center;font-size:13px;color:#5B6478;margin:6px 0 10px">Plans changed? <a href="${esc(o.cancelUrl)}" style="color:#b3261e;font-weight:bold">Cancel or pick another time</a></p>`,
    `${FOOT}<br>${o.byAgent ? "You're getting this because Esi arranged this meeting with you." : "You're getting this because you booked a meeting at ozirealty.com.au."}`,
  );
}

export function agentNewHtml(o: {
  name: string;
  start: Date;
  end: Date;
  rows: [string, string][];
  meet: string;
  crmUrl: string | null;
  cancelUrl: string;
  byAgent: boolean;
  isNew: boolean;
}) {
  const tag = o.isNew
    ? `<span style="display:inline-block;background:#e3f4ea;color:#1f7a4d;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:bold">New contact</span>&nbsp; `
    : `<span style="display:inline-block;background:#efe8fb;color:#5b2bb5;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:bold">Already in your CRM</span>&nbsp; `;
  const lead = o.byAgent ? `You booked a meeting with ${esc(o.name)}. They have been emailed the Meet link.` : `${esc(o.name)} booked a meeting from the website.`;
  return shell(
    o.byAgent ? "Meeting sent" : "New website booking",
    `<p style="font-size:15px;line-height:1.55;color:#3c475e;margin:0 0 12px">${o.byAgent ? "" : tag}${lead}</p>
     ${card(o.start, o.end, "#0033cc", o.rows)}
     <div style="margin:4px 0 10px">${o.meet ? btn(o.meet, "▶ Join Meet", "#1a73e8") : ""}${o.crmUrl ? btn(o.crmUrl, "Open in CRM", "#13254A") : ""}${btn(o.cancelUrl, "Cancel meeting", "#ffffff", "#b3261e", "#efc2bd")}</div>`,
    "Sent by your Ozi Realty CRM.",
    false,
  );
}

export function cancelHtml(o: { greeting: string; start: Date; end: Date; text: string; reason: string; rebook: string | null; toAgent: boolean }) {
  return shell(
    "Meeting cancelled",
    `<p style="font-size:15px;margin:0 0 6px">${esc(o.greeting)}</p>
     <p style="font-size:15px;line-height:1.55;color:#3c475e;margin:0 0 16px">${esc(o.text)}</p>
     ${card(o.start, o.end, "#8a90a0", o.reason ? [["Reason", o.reason]] : [])}
     ${o.rebook ? `<div style="text-align:center;margin:6px 0 12px">${btn(o.rebook, "Book another time", "#0033cc")}</div>` : ""}`,
    o.toAgent ? "Sent by your Ozi Realty CRM." : FOOT,
    !o.toAgent,
  );
}

/** Outlook web "add event" link. */
export function addToOutlook(start: Date, end: Date, title: string, body: string) {
  return `https://outlook.live.com/calendar/0/deeplink/compose?${new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: title, startdt: start.toISOString(), enddt: end.toISOString(), body })}`;
}
