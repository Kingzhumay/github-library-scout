import { describe, expect, it } from "vitest";
import { averageOr, incomeMeter, meterMax } from "@/lib/meter-helpers";

describe("incomeMeter", () => {
  it("multiplies count by fee", () => {
    expect(incomeMeter(40, 600, 100)).toEqual({
      monthly: 24000,
      yearly: 288000,
      pct: 40,
      full: 60000,
    });
  });
  it("caps percent at 100 and handles bad input", () => {
    expect(incomeMeter(150, 500, 100).pct).toBe(100);
    expect(incomeMeter(-5, Number.NaN, 0)).toEqual({ monthly: 0, yearly: 0, pct: 0, full: 0 });
  });
});

describe("meterMax / averageOr", () => {
  it("never below current", () => {
    expect(meterMax(50, 80)).toBe(80);
    expect(meterMax(0, 0)).toBe(1);
  });
  it("averages positive values", () => {
    expect(averageOr([499, "999", 0, null], 1)).toBe(749);
    expect(averageOr([], 300)).toBe(300);
  });
});
