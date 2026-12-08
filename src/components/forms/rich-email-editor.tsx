"use client";

import * as React from "react";
import { RICH, isRich, plainToRich, sanitizeRich } from "@/lib/rich-email";

/**
 * Gmail-style editing for an email draft (owner, 2026-12-08, approved preview):
 * undo/redo, font, size, bold/italic/underline, text colour, highlight, emoji, align,
 * lists, indent, link, clear formatting. Desktop: tools above the text. Phone: tools
 * in a sideways-scrolling bar under it. The value is stored with the RICH marker and is
 * sanitised again on the server before it is saved or sent.
 */
const COLOURS = ["#0b1a33", "#555e6e", "#D84315", "#c62828", "#0033cc", "#1d7a46", "#7b1fa2", "#f5a623"];
const HIGHLIGHTS = ["#fff3a0", "#ffd8c8", "#d6f5e1", "#dbe6ff", "#f3dcff", "#ffffff"];
const EMOJI = ["😊", "🎄", "🎉", "🏠", "🔑", "📈", "📍", "✅", "👋", "🙏", "⭐", "☀️", "❤️", "👍", "📞", "📅"];

export function RichEmailEditor({
  value,
  onChange,
  name,
  label = "Message",
}: {
  /** Plain AI text or a stored RICH body. Read once, on mount. */
  value: string;
  onChange?: (v: string) => void;
  /** When set, a hidden input carries the value for a plain <form>. */
  name?: string;
  label?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [out, setOut] = React.useState(() => (isRich(value) ? value : RICH + plainToRich(value)));
  const [pop, setPop] = React.useState<"c" | "h" | "e" | null>(null);

  React.useEffect(() => {
    if (ref.current) ref.current.innerHTML = sanitizeRich(out);
    try {
      document.execCommand("styleWithCSS", false, "true");
    } catch {}
    // Mount only: the editor owns its content from here on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sync = () => {
    const v = RICH + (ref.current?.innerHTML ?? "");
    setOut(v);
    onChange?.(v);
  };
  const cmd = (c: string, v?: string) => {
    ref.current?.focus();
    document.execCommand(c, false, v);
    setPop(null);
    sync();
  };
  const btn = "h-8 min-w-8 px-1.5 rounded-md text-[14px] hover:bg-black/5 dark:hover:bg-white/10 shrink-0";
  const tap = (fn: () => void) => ({ onMouseDown: (e: React.MouseEvent) => { e.preventDefault(); fn(); } });
  const sep = <span className="w-px h-5 bg-black/10 dark:bg-white/15 mx-1 shrink-0" aria-hidden="true" />;

  const tools = (
    <div className="flex items-center gap-0.5 px-1.5 py-1 surface-2 overflow-x-auto sm:flex-wrap sm:overflow-visible" role="toolbar" aria-label="Formatting">
      <button type="button" className={btn} title="Undo" {...tap(() => cmd("undo"))}>↶</button>
      <button type="button" className={btn} title="Redo" {...tap(() => cmd("redo"))}>↷</button>
      {sep}
      <select aria-label="Font" className="h-8 rounded-md bg-transparent text-[13px] shrink-0" onChange={(e) => cmd("fontName", e.target.value)} defaultValue="Arial">
        <option value="Arial">Sans serif</option>
        <option value="Georgia">Serif</option>
        <option value="Courier New">Fixed width</option>
      </select>
      <select aria-label="Size" className="h-8 rounded-md bg-transparent text-[13px] shrink-0" onChange={(e) => cmd("fontSize", e.target.value)} defaultValue="3">
        <option value="2">Small</option>
        <option value="3">Normal</option>
        <option value="5">Large</option>
        <option value="6">Huge</option>
      </select>
      {sep}
      <button type="button" className={btn} title="Bold" {...tap(() => cmd("bold"))}><b>B</b></button>
      <button type="button" className={btn} title="Italic" {...tap(() => cmd("italic"))}><i>I</i></button>
      <button type="button" className={btn} title="Underline" {...tap(() => cmd("underline"))}><u>U</u></button>
      <span className="relative shrink-0">
        <button type="button" className={btn} title="Text colour" {...tap(() => setPop(pop === "c" ? null : "c"))}>
          <span style={{ borderBottom: "3px solid #D84315" }}>A</span>
        </button>
        {pop === "c" && (
          <span className="absolute z-30 top-9 left-0 flex flex-wrap gap-1.5 w-[150px] p-2 rounded-xl border surface-1 bg-white dark:bg-[#1b2333] shadow-lg">
            {COLOURS.map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} className="w-6 h-6 rounded-full border" style={{ background: c }} {...tap(() => cmd("foreColor", c))} />
            ))}
          </span>
        )}
      </span>
      <span className="relative shrink-0">
        <button type="button" className={btn} title="Highlight" {...tap(() => setPop(pop === "h" ? null : "h"))}>🖍</button>
        {pop === "h" && (
          <span className="absolute z-30 top-9 left-0 flex flex-wrap gap-1.5 w-[120px] p-2 rounded-xl border bg-white dark:bg-[#1b2333] shadow-lg">
            {HIGHLIGHTS.map((c) => (
              <button key={c} type="button" aria-label={`Highlight ${c}`} className="w-6 h-6 rounded-full border" style={{ background: c }} {...tap(() => cmd("hiliteColor", c))} />
            ))}
          </span>
        )}
      </span>
      <span className="relative shrink-0">
        <button type="button" className={btn} title="Emoji" {...tap(() => setPop(pop === "e" ? null : "e"))}>😊</button>
        {pop === "e" && (
          <span className="absolute z-30 top-9 left-0 sm:left-auto sm:right-0 flex flex-wrap gap-1 w-[216px] p-2 rounded-xl border bg-white dark:bg-[#1b2333] shadow-lg">
            {EMOJI.map((e) => (
              <button key={e} type="button" className="w-8 h-8 text-[20px] rounded-md hover:bg-black/5" {...tap(() => cmd("insertText", e))}>{e}</button>
            ))}
          </span>
        )}
      </span>
      {sep}
      <button type="button" className={btn} title="Align left" {...tap(() => cmd("justifyLeft"))}>⯇</button>
      <button type="button" className={btn} title="Centre" {...tap(() => cmd("justifyCenter"))}>≡</button>
      <button type="button" className={btn} title="Numbered list" {...tap(() => cmd("insertOrderedList"))}>1.</button>
      <button type="button" className={btn} title="Bullets" {...tap(() => cmd("insertUnorderedList"))}>•</button>
      <button type="button" className={btn} title="Indent" {...tap(() => cmd("indent"))}>⇥</button>
      <button type="button" className={btn} title="Outdent" {...tap(() => cmd("outdent"))}>⇤</button>
      {sep}
      <button
        type="button"
        className={btn}
        title="Link"
        {...tap(() => {
          const url = window.prompt("Link address", "https://");
          if (url && /^(https?:\/\/|mailto:|tel:)/i.test(url.trim())) cmd("createLink", url.trim());
        })}
      >
        🔗
      </button>
      <button type="button" className={btn} title="Remove formatting" {...tap(() => cmd("removeFormat"))}>T̸</button>
    </div>
  );

  return (
    <div>
      <p className="block font-bold text-[13.5px] mb-1.5">{label}</p>
      <div className="rounded-xl border-[1.5px] overflow-visible">
        <div className="hidden sm:block border-b">{tools}</div>
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          onInput={sync}
          onBlur={sync}
          className="min-h-[220px] max-h-[60vh] overflow-y-auto px-3 py-2.5 text-[16px] sm:text-[14.5px] leading-relaxed outline-none [&_p]:mb-3 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_a]:underline"
        />
        <div className="sm:hidden border-t">{tools}</div>
      </div>
      <p className="text-[12px] text-3 mt-1">Your signature and the unsubscribe line are added below automatically.</p>
      {name && <input type="hidden" name={name} value={out} />}
    </div>
  );
}
