import { describe, expect, it } from "vitest";
import { parseWaLink, waAppUrl, waWebUrl } from "@/lib/whatsapp-open";

describe("whatsapp links", () => {
  it("reads wa.me and api links", () => {
    expect(parseWaLink("https://wa.me/919876543210?text=Hi%20there")).toEqual({
      phone: "919876543210",
      text: "Hi there",
    });
    expect(parseWaLink("https://wa.me/?text=x")).toEqual({ phone: "", text: "x" });
    expect(parseWaLink("https://api.whatsapp.com/send?phone=91999&text=a")).toEqual({
      phone: "91999",
      text: "a",
    });
    expect(parseWaLink("https://example.com/wa.me")).toBeNull();
    expect(parseWaLink("tel:123")).toBeNull();
  });
  it("builds app and web links", () => {
    const t = { phone: "919876543210", text: "Fee ₹500\nUPI: a@b" };
    expect(waAppUrl(t)).toMatch(/^whatsapp:\/\/send\?phone=919876543210&text=/);
    expect(new URL(waWebUrl(t)).searchParams.get("text")).toBe(t.text);
    expect(waAppUrl({ phone: "", text: "x" })).toBe("whatsapp://send?text=x");
  });
});
