import { describe, expect, it } from "vitest";
import i18n from "i18next";
import { en } from "@/locales/en";
import { adminTabs } from "@/lib/nav";
import {
  ownerDecisionMessage,
  payreqErrorKey,
  payreqOrder,
  pendingBadge,
  rejectInput,
} from "@/lib/payreq-helpers";

const t = i18n.createInstance();
await t.init({ lng: "en", resources: { en: { translation: en } } });

describe("payment requests (Super Admin)", () => {
  it("maps verify errors to messages", () => {
    expect(payreqErrorKey({ message: "LP_ALREADY_DECIDED" })).toBe("payreq.errDecided");
    expect(payreqErrorKey({ message: "LP_NOT_FOUND" })).toBe("payreq.errNotFound");
    expect(payreqErrorKey({ message: "LP_NOT_ALLOWED" })).toBe("payreq.errNotAllowed");
    expect(payreqErrorKey({ message: "network" })).toBe("payreq.errSave");
    expect(payreqErrorKey(null)).toBe("payreq.errSave");
  });

  it("needs a real reject reason", () => {
    expect(rejectInput.safeParse({ reason: "  no " }).success).toBe(false);
    expect(rejectInput.safeParse({ reason: "x".repeat(201) }).success).toBe(false);
    const ok = rejectInput.safeParse({ reason: "  UTR not found " });
    expect(ok.success && ok.data.reason).toBe("UTR not found");
  });

  it("orders pending oldest first, decided newest first", () => {
    expect(payreqOrder("pending")).toEqual({ column: "created_at", ascending: true });
    expect(payreqOrder("verified")).toEqual({ column: "decided_at", ascending: false });
    expect(payreqOrder("rejected")).toEqual({ column: "decided_at", ascending: false });
  });

  it("badge hides at 0 and caps at 99", () => {
    expect(pendingBadge(undefined)).toBe(0);
    expect(pendingBadge(0)).toBe(0);
    expect(pendingBadge(3)).toBe(3);
    expect(pendingBadge(250)).toBe(99);
  });

  it("puts the badge only on the Payments tab", () => {
    const tabs = adminTabs(4);
    expect(tabs.find((x) => x.to === "/admin/payments")?.badge).toBe(4);
    expect(tabs.filter((x) => x.badge).length).toBe(1);
    expect(adminTabs(0).some((x) => x.badge)).toBe(false);
  });

  it("writes the owner WhatsApp text", () => {
    const v = ownerDecisionMessage(t.t, {
      status: "verified",
      library: "Gyan & Co",
      amount: 499,
      utr: "1234 5678 9012",
      expiry: "24 Jan 2027",
    });
    expect(v).toContain("*Gyan & Co*");
    expect(v).toContain("123456789012");
    expect(v).toContain("*24 Jan 2027*");
    const r = ownerDecisionMessage(t.t, {
      status: "rejected",
      library: "Gyan",
      amount: 499,
      utr: "123456789012",
      reason: "Amount <499> missing",
    });
    expect(r).toContain("Amount <499> missing");
    expect(r).not.toContain("&lt;");
  });
});
