import { describe, expect, it } from "vitest";
import { DEFAULT_HALF_TIMES, quickShiftErrorCode, validHalfTimes } from "@/lib/quick-shift";

describe("quick full/half shift setup", () => {
  it("accepts the default half times", () => {
    expect(validHalfTimes(DEFAULT_HALF_TIMES)).toBe(true);
  });
  it("rejects halves that overlap or run backwards", () => {
    expect(validHalfTimes({ ...DEFAULT_HALF_TIMES, firstEnd: "15:00" })).toBe(false);
    expect(validHalfTimes({ ...DEFAULT_HALF_TIMES, secondEnd: "13:00" })).toBe(false);
    expect(validHalfTimes({ ...DEFAULT_HALF_TIMES, firstStart: "" })).toBe(false);
  });
  it("maps database errors", () => {
    expect(quickShiftErrorCode({ message: "LP_SHIFTS_EXIST" })).toBe("LP_SHIFTS_EXIST");
    expect(quickShiftErrorCode({ message: "LP_LIMIT_SHIFTS: plan allows 1" })).toBe(
      "LP_LIMIT_SHIFTS",
    );
    expect(quickShiftErrorCode(new Error("boom"))).toBe("FAILED");
  });
});
