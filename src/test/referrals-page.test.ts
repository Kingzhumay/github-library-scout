import { describe, expect, it } from "vitest";
import { istDate, referralLink, summarizeReferrals, toReferralRows } from "@/lib/referral-helpers";

describe("referralLink", () => {
  it("builds /join?ref=CODE and cleans the code", () => {
    expect(referralLink("https://lp.example/", "k7m2qx")).toBe(
      "https://lp.example/join?ref=K7M2QX",
    );
    expect(referralLink("https://lp.example", " K7-M2QX ")).toBe(
      "https://lp.example/join?ref=K7M2QX",
    );
  });
});

describe("toReferralRows", () => {
  it("returns [] for non-arrays", () => {
    expect(toReferralRows(null)).toEqual([]);
    expect(toReferralRows({})).toEqual([]);
  });
  it("normalises amount and unknown status", () => {
    const rows = toReferralRows([
      {
        id: "a",
        library_name: "X",
        city: null,
        joined_at: null,
        status: "earned",
        amount: "100.00",
      },
      { id: "b", status: "weird", amount: "x" },
    ]);
    expect(rows[0]!.amount).toBe(100);
    expect(rows[0]!.status).toBe("earned");
    expect(rows[1]!.status).toBe("pending");
    expect(rows[1]!.amount).toBe(0);
    expect(rows[1]!.library_name).toBeNull();
  });
});

describe("summarizeReferrals", () => {
  it("counts by status and skips void", () => {
    const rows = toReferralRows([
      { id: "1", status: "pending", amount: 100 },
      { id: "2", status: "earned", amount: 100 },
      { id: "3", status: "earned", amount: 150 },
      { id: "4", status: "used", amount: 100 },
      { id: "5", status: "void", amount: 100 },
    ]);
    expect(summarizeReferrals(rows)).toEqual({
      joined: 4,
      pending: 1,
      earned: 2,
      used: 1,
      earnedAmount: 250,
      usedAmount: 100,
    });
  });
  it("is all zero for no rows", () => {
    expect(summarizeReferrals([]).joined).toBe(0);
  });
});

describe("istDate", () => {
  it("shifts to India time", () => {
    expect(istDate("2026-12-25T19:00:00Z")).toBe("2026-12-26");
    expect(istDate("2026-12-25T10:00:00Z")).toBe("2026-12-25");
  });
  it("handles empty and bad input", () => {
    expect(istDate(null)).toBeNull();
    expect(istDate("nope")).toBeNull();
  });
});
