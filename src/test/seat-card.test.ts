import { describe, expect, it } from "vitest";
import { duesStatus, seatMatches, shiftLabel } from "@/lib/seat-helpers";

const shifts = [
  { bit: 1 as const, name: "Morning" },
  { bit: 2 as const, name: "Evening" },
];

describe("seat card helpers", () => {
  it("fee status", () => {
    expect(duesStatus(undefined)).toBe("paid");
    expect(duesStatus({ kind: "regular", balance_due: 0 })).toBe("paid");
    expect(duesStatus({ kind: "regular", balance_due: 200 })).toBe("unpaid");
    expect(duesStatus({ kind: "trial", balance_due: 50 })).toBe("trial");
  });
  it("shift label", () => {
    expect(shiftLabel(3, shifts)).toBe("full");
    expect(shiftLabel(2, shifts)).toBe("Evening");
    expect(shiftLabel(1, [])).toBe("");
  });
  it("filters", () => {
    expect(seatMatches(false, [], "vacant", "all")).toBe(true);
    expect(seatMatches(true, ["paid"], "vacant", "all")).toBe(false);
    expect(seatMatches(false, [], "occupied", "all")).toBe(false);
    expect(seatMatches(true, ["paid", "unpaid"], "all", "unpaid")).toBe(true);
    expect(seatMatches(false, [], "all", "paid")).toBe(false);
    expect(seatMatches(true, ["trial"], "all", "trial")).toBe(true);
  });
});
