import { describe, expect, it } from "vitest";
import { SLUG_MAX, slugify } from "./slug";

describe("slugify", () => {
  it("never cuts a word in half (the live '...before-signi' address, 2026-12-18)", () => {
    const title = "Property Management in 2027: The things that agent does not tell you before signing a contract";
    const s = slugify(title);
    expect(s.length).toBeLessThanOrEqual(SLUG_MAX);
    const words = title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ");
    for (const w of s.split("-")) expect(words).toContain(w);
    expect(s).toBe("property-management-in-2027-the-things-that-agent-does-not-tell-you");
  });

  it("keeps short titles whole and clean", () => {
    expect(slugify("Selling in Norwood this spring!")).toBe("selling-in-norwood-this-spring");
    expect(slugify("Café & Crème")).toBe("cafe-creme");
  });

  it("falls back when nothing usable is left", () => {
    expect(slugify("!!!")).toBe("post");
    expect(slugify("سلام")).toBe("post");
  });

  it("does not end on a dash", () => {
    expect(slugify("a ".repeat(60))).not.toMatch(/-$/);
  });
});
