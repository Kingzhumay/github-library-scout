import { describe, expect, it } from "vitest";
import { discountAmount, halfDayMasks } from "@/lib/booking-helpers";

describe("discountAmount", () => {
  it("rupees as typed", () => expect(discountAmount("rs", 200, 1000)).toBe(200));
  it("percent of fee + locker, rounded", () => {
    expect(discountAmount("pct", 10, 1000)).toBe(100);
    expect(discountAmount("pct", 15, 999)).toBe(150);
  });
  it("percent capped at 100 and never negative", () => {
    expect(discountAmount("pct", 150, 800)).toBe(800);
    expect(discountAmount("pct", -5, 800)).toBe(0);
    expect(discountAmount("rs", -5, 800)).toBe(0);
  });
});

describe("halfDayMasks", () => {
  const s = (bit: number, start_time: string) => ({ bit, start_time });
  it("none for fewer than 3 shifts", () => {
    expect(halfDayMasks([s(1, "06:00"), s(2, "12:00")])).toBeNull();
  });
  it("splits 4 shifts by start time, never overlapping", () => {
    const h = halfDayMasks([s(4, "14:00"), s(1, "06:00"), s(8, "18:00"), s(2, "10:00")]);
    expect(h).toEqual([3, 12]);
    expect(h![0] & h![1]).toBe(0);
  });
  it("3 shifts: first two, then the last", () => {
    expect(halfDayMasks([s(1, "06:00"), s(2, "12:00"), s(4, "18:00")])).toEqual([3, 4]);
  });
});
