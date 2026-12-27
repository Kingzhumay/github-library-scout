import { describe, expect, it } from "vitest";
import { FREE_DB_BYTES, WARN_PCT, usagePercent } from "@/components/admin/UsageCard";
import { setupErrorCode } from "@/lib/seat-helpers";
import { RESTORE_ORDER, prepareRow } from "@/lib/restore";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

describe("usagePercent", () => {
  it("rounds and caps", () => {
    expect(usagePercent(0)).toBe(0);
    expect(usagePercent(FREE_DB_BYTES * 0.7)).toBe(WARN_PCT);
    expect(usagePercent(FREE_DB_BYTES * 2)).toBe(100);
    expect(usagePercent(Number.NaN)).toBe(0);
  });
});

describe("first shift guard", () => {
  it("maps the database error to its own message", () => {
    expect(setupErrorCode({ message: "LP_USE_QUICK_SHIFTS" })).toBe("LP_USE_QUICK_SHIFTS");
  });
  it("has text in every language", () => {
    for (const l of [en, hi, hinglish]) {
      expect(l.setup.err.LP_USE_QUICK_SHIFTS).toBeTruthy();
      expect(l.shifts.firstHint).toBeTruthy();
      expect(l.entry.missing.create).toBeTruthy();
      expect(l.usage.warn).toBeTruthy();
    }
  });
});

describe("restore keeps the payment link safe", () => {
  const now = new Date();
  it("writes payment requests before income entries", () => {
    expect(RESTORE_ORDER.indexOf("payment_requests")).toBeLessThan(
      RESTORE_ORDER.indexOf("plan_history"),
    );
  });
  it("drops the link when requests are not restored", () => {
    const row = { id: "h", request_id: "r" };
    expect(prepareRow("plan_history", row, { now, keepReferral: false })["request_id"]).toBeNull();
    expect(
      prepareRow("plan_history", row, { now, keepReferral: false, keepRequestLink: true })[
        "request_id"
      ],
    ).toBe("r");
  });
});
