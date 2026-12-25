import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import {
  PLAN_DAYS,
  adminWhatsAppMessage,
  bestOffer,
  finalAmount,
  isValidUtr,
  offerApplies,
  offerDiscount,
  planDays,
  type Offer,
} from "@/lib/subscription-pricing";

const offer = (o: Partial<Offer> = {}): Offer => ({
  id: "o1",
  name: "New Year",
  kind: "percent",
  value: 10,
  plan_ids: [],
  start_date: "2027-01-01",
  end_date: "2027-01-31",
  max_uses: null,
  used_count: 0,
  active: true,
  ...o,
});

describe("offerApplies", () => {
  it("runs only between start and end date (inclusive)", () => {
    expect(offerApplies(offer(), "p1", "2026-12-31")).toBe(false);
    expect(offerApplies(offer(), "p1", "2027-01-01")).toBe(true);
    expect(offerApplies(offer(), "p1", "2027-01-31")).toBe(true);
    expect(offerApplies(offer(), "p1", "2027-02-01")).toBe(false);
  });
  it("needs active and uses left", () => {
    expect(offerApplies(offer({ active: false }), "p1", "2027-01-10")).toBe(false);
    expect(offerApplies(offer({ max_uses: 5, used_count: 5 }), "p1", "2027-01-10")).toBe(false);
    expect(offerApplies(offer({ max_uses: 5, used_count: 4 }), "p1", "2027-01-10")).toBe(true);
  });
  it("empty plan list = all plans, else only listed plans", () => {
    expect(offerApplies(offer({ plan_ids: null }), "p9", "2027-01-10")).toBe(true);
    expect(offerApplies(offer({ plan_ids: ["p1"] }), "p1", "2027-01-10")).toBe(true);
    expect(offerApplies(offer({ plan_ids: ["p1"] }), "p2", "2027-01-10")).toBe(false);
  });
});

describe("offerDiscount", () => {
  it("percent rounds to 2 decimals", () => {
    expect(offerDiscount({ kind: "percent", value: 15 }, 333)).toBe(49.95);
    expect(offerDiscount({ kind: "percent", value: "12.5" }, 99.99)).toBe(12.5);
  });
  it("flat never exceeds the amount", () => {
    expect(offerDiscount({ kind: "flat", value: 100 }, 499)).toBe(100);
    expect(offerDiscount({ kind: "flat", value: 600 }, 499)).toBe(499);
    expect(offerDiscount({ kind: "flat", value: 50 }, 0)).toBe(0);
  });
});

describe("bestOffer", () => {
  it("picks the biggest ₹ discount among running offers", () => {
    const list = [
      offer({ id: "a", kind: "percent", value: 10 }),
      offer({ id: "b", kind: "flat", value: 80 }),
      offer({ id: "c", kind: "flat", value: 200, active: false }),
    ];
    const best = bestOffer(list, "p1", 500, "2027-01-10");
    expect(best?.offer.id).toBe("b");
    expect(best?.discount).toBe(80);
  });
  it("returns null when nothing applies", () => {
    expect(bestOffer([offer({ plan_ids: ["x"] })], "p1", 500, "2027-01-10")).toBeNull();
    expect(bestOffer([], "p1", 500, "2027-01-10")).toBeNull();
  });
});

describe("finalAmount / planDays", () => {
  it("never goes below 0", () => {
    expect(finalAmount(499, 100)).toBe(399);
    expect(finalAmount(499, 600)).toBe(0);
    expect(finalAmount(499.5, 0.25)).toBe(499.25);
  });
  it("defaults to 30 days per plan purchase", () => {
    expect(PLAN_DAYS).toBe(30);
    expect(planDays()).toBe(30);
    expect(planDays(0)).toBe(30);
    expect(planDays(2.5)).toBe(30);
    expect(planDays(90)).toBe(90);
  });
});

describe("isValidUtr", () => {
  it("accepts exactly 12 digits, spaces ignored", () => {
    expect(isValidUtr("123456789012")).toBe(true);
    expect(isValidUtr(" 1234 5678 9012 ")).toBe(true);
  });
  it("rejects other lengths and letters", () => {
    expect(isValidUtr("12345678901")).toBe(false);
    expect(isValidUtr("1234567890123")).toBe(false);
    expect(isValidUtr("12345678901a")).toBe(false);
    expect(isValidUtr("")).toBe(false);
  });
});

describe("adminWhatsAppMessage", () => {
  const t = ((k: string) => k) as unknown as TFunction;
  it("has library, plan, amount and the clean UTR", () => {
    const msg = adminWhatsAppMessage(t, {
      library: "Gyan Library",
      plan: "Basic",
      amount: 1299,
      utr: "1234 5678 9012",
    });
    expect(msg).toContain("*Gyan Library*");
    expect(msg).toContain("Basic");
    expect(msg).toContain("₹1,299");
    expect(msg).toContain("UTR: *123456789012*");
  });
});
