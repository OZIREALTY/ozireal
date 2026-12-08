import { describe, expect, it } from "vitest";
import { RICH, bodyText, sanitizeRich } from "./rich-email";

describe("sanitizeRich", () => {
  it("keeps allowed formatting", () => {
    expect(sanitizeRich('<p><b>Hi</b> <span style="color:#D84315">there</span></p>')).toBe('<p><b>Hi</b> <span style="color:#D84315">there</span></p>');
  });
  it("drops scripts, handlers and bad links", () => {
    const out = sanitizeRich('<p onclick="x()">a<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">l</a><span style="background:url(x)">s</span></p>');
    expect(out).not.toMatch(/script|onerror|onclick|javascript|img|url\(/i);
    expect(out).toContain("a");
  });
  it("converts font tags and keeps safe links", () => {
    expect(sanitizeRich('<font color="#0033cc" size="5">big</font><a href="https://x.com">x</a>')).toBe('<span style="color:#0033cc;font-size:20px">big</span><a href="https://x.com" style="color:#0033cc">x</a>');
  });
  it("closes unclosed tags and flattens to text", () => {
    expect(sanitizeRich("<p><b>x")).toBe("<p><b>x</b></p>");
    expect(bodyText(RICH + "<p>Hi 😊</p><ul><li>one</li></ul>")).toBe("Hi 😊\n\n• one");
  });
});
