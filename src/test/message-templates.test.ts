import { describe, expect, it } from "vitest";
import { fillTemplate, messageText, readTemplates, writeTemplates } from "@/lib/message-templates";

describe("message templates", () => {
  it("fills placeholders and drops lines with only empty ones", () => {
    expect(fillTemplate("Hi {name}\nUPI: {upi}\nBye", { name: "Aman" })).toBe("Hi Aman\nBye");
    expect(fillTemplate("Pay {amount} {unknown}", { amount: "₹500" })).toBe("Pay ₹500 {unknown}");
  });
  it("reads and writes without losing other keys", () => {
    const saved = writeTemplates({ a: 1 }, { fee: " Pay {amount} ", welcome: "  " });
    expect(saved).toEqual({ a: 1, messages: { fee: "Pay {amount}" } });
    expect(readTemplates(saved)).toEqual({ fee: "Pay {amount}" });
    expect(readTemplates(null)).toEqual({});
    expect(readTemplates({ messages: { fee: 5 } })).toEqual({});
  });
  it("uses the library text, else the default", () => {
    const d = { fee: "D {name}", advance: "A", late: "L", renew: "R", welcome: "W", rules: "X" };
    expect(messageText("fee", {}, d, { name: "A" })).toBe("D A");
    expect(messageText("fee", { fee: "Mine {name}" }, d, { name: "A" })).toBe("Mine A");
  });
});
