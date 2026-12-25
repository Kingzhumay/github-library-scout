import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import {
  MIN_PAY,
  adminWhatsAppMessage,
  finalAmount,
  isMissingReferral,
  isReferralRefused,
  referralUse,
} from "@/lib/subscription-pricing";
import { PAYREQ_FIELDS, PAYREQ_FIELDS_BASE } from "@/lib/payreq-helpers";
import { isMissingColumn } from "@/lib/db-errors";

describe("referralUse (Step 13E-3)", () => {
  it("uses the whole reward when the fee is bigger", () => {
    expect(referralUse(100, 999, 0)).toBe(100);
    expect(referralUse("200", 999, 100)).toBe(200);
  });
  it("never lets offer + referral reach the list price (DB needs amount_paid > 0)", () => {
    const list = 299;
    const off = 250;
    const ref = referralUse(100, list, off);
    expect(ref).toBe(48);
    expect(off + ref).toBeLessThanOrEqual(list);
    expect(finalAmount(list, off + ref)).toBe(MIN_PAY);
  });
  it("is 0 when nothing is available or nothing is left to pay", () => {
    expect(referralUse(0, 999, 0)).toBe(0);
    expect(referralUse(null, 999, 0)).toBe(0);
    expect(referralUse(-50, 999, 0)).toBe(0);
    expect(referralUse(100, 1, 0)).toBe(0);
    expect(referralUse(100, 500, 500)).toBe(0);
    expect(referralUse(100, 0, 0)).toBe(0);
  });
  it("rounds to paise", () => {
    expect(referralUse(100, 100.555, 0)).toBe(99.56);
  });
});

describe("referral error helpers", () => {
  it("spots a missing 13E-1 migration", () => {
    expect(isMissingReferral({ code: "PGRST202", message: "Could not find the function" })).toBe(
      true,
    );
    expect(isMissingReferral({ code: "42883", message: "function does not exist" })).toBe(true);
    expect(
      isMissingReferral({
        code: "PGRST204",
        message: "Could not find the 'referral_discount' column",
      }),
    ).toBe(true);
    expect(isMissingReferral({ code: "23505", message: "duplicate" })).toBe(false);
    expect(isMissingReferral(null)).toBe(false);
  });
  it("spots a refused referral amount", () => {
    expect(isReferralRefused({ message: "LP_REFERRAL_DISCOUNT" })).toBe(true);
    expect(
      isReferralRefused({
        message: 'violates check constraint "payment_requests_referral_discount_check"',
      }),
    ).toBe(true);
    expect(isReferralRefused({ message: "other" })).toBe(false);
  });
  it("payments list falls back to the old columns", () => {
    expect(PAYREQ_FIELDS).toContain("referral_discount");
    expect(PAYREQ_FIELDS_BASE).not.toContain("referral_discount");
    expect(
      isMissingColumn(
        { code: "42703", message: "column payment_requests.referral_discount does not exist" },
        "referral_discount",
      ),
    ).toBe(true);
  });
});

describe("adminWhatsAppMessage with referral", () => {
  const t = ((k: string) => k) as unknown as TFunction;
  const base = { library: "Gyan Library", plan: "Basic", amount: 899, utr: "123456789012" };
  it("adds the referral line only when used", () => {
    expect(adminWhatsAppMessage(t, { ...base, referral: 100 })).toContain(
      "subscription.wa.referral: − ₹100",
    );
    expect(adminWhatsAppMessage(t, base)).not.toContain("subscription.wa.referral");
    expect(adminWhatsAppMessage(t, { ...base, referral: 0 })).not.toContain(
      "subscription.wa.referral",
    );
  });
});
