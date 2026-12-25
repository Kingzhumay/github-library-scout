import { describe, expect, it } from "vitest";
import { APP_VERSION, MAKER } from "@/lib/app-info";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

describe("Step 13E-5 footer and legal pages", () => {
  it("has a version string", () => {
    expect(typeof APP_VERSION).toBe("string");
    expect(APP_VERSION.length).toBeGreaterThan(0);
  });

  it("credits Pixel Domain Lab with safe links", () => {
    expect(MAKER.url).toBe("https://pixeldomainlab.in");
    expect(MAKER.email).toMatch(/^[^@\s]+@pixeldomainlab\.in$/);
    expect(MAKER.instagram.startsWith("https://")).toBe(true);
  });

  it("fills every legal section in all three languages", () => {
    for (const loc of [en, hi, hinglish]) {
      for (const kind of ["privacy", "terms"] as const) {
        const page = loc.legal[kind];
        expect(page.title.trim()).not.toBe("");
        for (const s of ["s1", "s2", "s3", "s4", "s5", "s6"] as const) {
          expect(page[s].title.trim()).not.toBe("");
          expect(page[s].text.trim()).not.toBe("");
        }
      }
      expect(loc.footer.version).toContain("{{version}}");
      expect(loc.legal.updated).toContain("{{date}}");
    }
  });
});
