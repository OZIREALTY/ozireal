/**
 * Formatted email bodies (owner, 2026-12-08: Gmail-style editing tools).
 *
 * A draft body is plain text (with **bold** marks from the AI) until a person formats
 * it in the editor; then it is stored as a small HTML subset with the RICH marker in
 * front. Everything that renders or sends a body goes through `sanitizeRich`, an
 * allow-list rebuilt tag by tag: no attribute or style survives unless named here, so
 * a pasted script, event handler or tracking pixel cannot reach a recipient.
 */
export const RICH = "<!--rich-->";

export const isRich = (body: string | null | undefined) => !!body && body.startsWith(RICH);

const TAGS = new Set(["p", "div", "br", "b", "strong", "i", "em", "u", "span", "ul", "ol", "li", "a", "font"]);
const VOID = new Set(["br"]);
const SIZES: Record<string, string> = { "1": "11px", "2": "13px", "3": "15px", "4": "17px", "5": "20px", "6": "26px", "7": "32px" };
const FONTS = ["Arial", "Helvetica", "sans-serif", "Georgia", "serif", "Courier New", "monospace", "Times New Roman"];

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const colour = (v: string) => (/^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.\s,%]+\)|[a-z]{3,20})$/i.test(v.trim()) ? v.trim() : null);

function attrs(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) out[m[1].toLowerCase()] = (m[3] ?? m[4] ?? m[5] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return out;
}

function cleanStyle(style: string, extra: string[] = []): string {
  const keep: string[] = [...extra];
  for (const part of style.split(";")) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const k = part.slice(0, i).trim().toLowerCase();
    const v = part.slice(i + 1).trim();
    if ((k === "color" || k === "background-color") && colour(v)) keep.push(`${k}:${colour(v)}`);
    else if (k === "text-align" && /^(left|center|right|justify)$/.test(v)) keep.push(`text-align:${v}`);
    else if (k === "font-weight" && /^(bold|[4-9]00|normal)$/.test(v)) keep.push(`font-weight:${v}`);
    else if (k === "font-style" && /^(italic|normal)$/.test(v)) keep.push(`font-style:${v}`);
    else if (k === "text-decoration" || k === "text-decoration-line") { if (/underline/.test(v)) keep.push("text-decoration:underline"); }
    else if (k === "font-size" && /^(\d{1,2}(\.\d)?px|x?x-small|small|medium|large|x{0,2}-?large)$/.test(v)) keep.push(`font-size:${v}`);
    else if (k === "font-family") {
      const f = v.split(",").map((x) => x.trim().replace(/["']/g, "")).filter((x) => FONTS.includes(x));
      if (f.length) keep.push(`font-family:${f.map((x) => (x.includes(" ") ? `'${x}'` : x)).join(",")}`);
    } else if ((k === "margin-left" || k === "padding-left") && /^\d{1,3}px$/.test(v)) keep.push(`${k}:${v}`);
  }
  return keep.join(";");
}

/** Rebuild the HTML from allowed tags and styles only. Text is kept as the browser escaped it. */
export function sanitizeRich(html: string): string {
  const src = html.startsWith(RICH) ? html.slice(RICH.length) : html;
  const out: string[] = [];
  const open: { orig: string; tag: string }[] = [];
  // Drop whole dangerous blocks first, contents included.
  const cleaned = src.replace(/<(script|style|iframe|object|embed|template|svg|math|head|title)[\s\S]*?<\/\1\s*>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
  for (const tok of cleaned.split(/(<[^>]*>)/)) {
    if (!tok) continue;
    if (!tok.startsWith("<")) {
      out.push(tok.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
      continue;
    }
    const m = /^<\s*(\/)?\s*([a-zA-Z0-9]+)([^>]*)>$/.exec(tok);
    if (!m) continue;
    const close = !!m[1];
    let tag = m[2].toLowerCase();
    if (!TAGS.has(tag)) continue;
    if (close) {
      let at = -1;
      for (let i = open.length - 1; i >= 0; i--) if (open[i].orig === tag) { at = i; break; }
      if (at < 0) continue;
      while (open.length > at) out.push(`</${open.pop()!.tag}>`);
      continue;
    }
    const orig = tag;
    const a = attrs(m[3]);
    let attr = "";
    if (tag === "font") {
      const extra: string[] = [];
      if (a.color && colour(a.color)) extra.push(`color:${colour(a.color)}`);
      if (a.size && SIZES[a.size]) extra.push(`font-size:${SIZES[a.size]}`);
      if (a.face) extra.push(...cleanStyle(`font-family:${a.face}`).split(";").filter(Boolean));
      tag = "span";
      const st = cleanStyle(a.style ?? "", extra);
      if (st) attr = ` style="${escAttr(st)}"`;
    } else {
      let st = cleanStyle(a.style ?? "", a.align && /^(left|center|right)$/.test(a.align) ? [`text-align:${a.align}`] : []);
      if (tag === "a") {
        const href = (a.href ?? "").trim();
        if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) tag = "span";
        else {
          attr += ` href="${escAttr(href)}"`;
          if (!/(^|;)color:/.test(st)) st = st ? `color:#0033cc;${st}` : "color:#0033cc";
        }
      }
      if (st) attr += ` style="${escAttr(st)}"`;
    }
    if (VOID.has(tag)) {
      out.push(`<${tag}>`);
      continue;
    }
    out.push(`<${tag}${attr}>`);
    open.push({ orig, tag });
  }
  while (open.length) out.push(`</${open.pop()!.tag}>`);
  return out.join("");
}

/** The plain-text twin of a formatted body, for the text part of the email and for lists. */
export function richToText(html: string): string {
  const s = sanitizeRich(html)
    .replace(/<br>/g, "\n")
    .replace(/<li[^>]*>/g, "\n• ")
    .replace(/<\/(p|div|ul|ol)>/g, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  return s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Any body as plain text: formatted bodies are flattened, AI ** marks removed. */
export const bodyText = (body: string | null | undefined) => (!body ? "" : isRich(body) ? richToText(body) : body.replaceAll("**", ""));

/** Turn a plain AI draft into editor HTML: paragraphs, line breaks, **bold**. */
export function plainToRich(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\*\*([^*\n]{1,160})\*\*/g, "<b>$1</b>").replace(/\*\*/g, "").replace(/\n/g, "<br>")}</p>`)
    .join("");
}
