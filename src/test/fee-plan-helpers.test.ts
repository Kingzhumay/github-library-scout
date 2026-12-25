import { describe, expect, it } from "vitest";
import {
  builtInPlans,
  endAfterDays,
  endAfterMonths,
  freeShiftBits,
  overlappingShift,
  seatShiftHolders,
  shiftsOverlap,
  trialFee,
  validatePlan,
} from "@/lib/fee-plan-helpers";
import type { BookingRow } from "@/lib/seat-helpers";

describe("plan dates", () => {
  it("adds whole months minus a day", () => {
    expect(endAfterMonths("2026-01-01", 1)).toBe("2026-01-31");
    expect(endAfterMonths("2026-01-01", 2)).toBe("2026-02-28");
    expect(endAfterMonths("2026-01-15", 3)).toBe("2026-04-14");
  });
  it("counts trial days inclusive", () => {
    expect(endAfterDays("2026-01-10", 3)).toBe("2026-01-12");
    expect(endAfterDays("2026-01-10", 1)).toBe("2026-01-10");
  });
  it("prices a trial per day", () => {
    expect(trialFee(3, 50)).toBe(150);
    expect(trialFee(0, 50)).toBe(0);
  });
  it("built-in plans use the default fee", () => {
    const p = builtInPlans("b", 600);
    expect(p.map((x) => x.price)).toEqual([600, 1200, 1800, 3600, 50]);
    expect(p.at(-1)?.kind).toBe("trial");
  });
});

describe("validatePlan", () => {
  const ok = { name: "3 months", kind: "monthly" as const, length: "3", price: "1500", locker: "" };
  it("accepts a good plan", () => expect(validatePlan(ok)).toBeNull());
  it("rejects bad input", () => {
    expect(validatePlan({ ...ok, name: " " })).toBe("name");
    expect(validatePlan({ ...ok, length: "0" })).toBe("length");
    expect(validatePlan({ ...ok, kind: "trial", length: "61" })).toBe("length");
    expect(validatePlan({ ...ok, price: "" })).toBe("price");
  });
});

describe("shift overlap", () => {
  const s = (id: string, a: string, b: string) => ({ id, start_time: a, end_time: b });
  it("allows touching shifts", () => {
    expect(shiftsOverlap(s("1", "06:00", "12:00"), s("2", "12:00", "18:00"))).toBe(false);
  });
  it("finds overlapping shifts, including past midnight", () => {
    expect(shiftsOverlap(s("1", "06:00", "12:00"), s("2", "11:00", "15:00"))).toBe(true);
    expect(shiftsOverlap(s("1", "22:00", "06:00"), s("2", "05:00", "09:00"))).toBe(true);
    expect(shiftsOverlap(s("1", "22:00", "06:00"), s("2", "06:00", "22:00"))).toBe(false);
  });
  it("skips the shift being edited", () => {
    const list = [s("1", "06:00", "12:00"), s("2", "12:00", "18:00")];
    expect(overlappingShift(list, { start_time: "07:00", end_time: "11:00" }, "1")).toBeUndefined();
    expect(overlappingShift(list, { start_time: "11:00", end_time: "13:00" }, "1")?.id).toBe("2");
  });
});

describe("seat shift holders", () => {
  const bk = (mask: number, start: string, end: string, name: string): BookingRow => ({
    id: name,
    seat_id: "s1",
    slot_mask: mask,
    start_date: start,
    end_date: end,
    student: { name },
  });
  it("lets a second student take a free shift on the same seat", () => {
    const h = seatShiftHolders(
      "s1",
      [bk(1, "2026-01-01", "2026-01-31", "Ravi")],
      "2026-01-10",
      "2026-02-09",
    );
    expect(h.get(1)).toBe("Ravi");
    expect(freeShiftBits(7, h)).toEqual([2, 4]);
  });
  it("ignores bookings outside the dates or on other seats", () => {
    const h = seatShiftHolders(
      "s1",
      [
        bk(7, "2025-01-01", "2025-01-31", "Old"),
        { ...bk(7, "2026-01-01", "2026-12-31", "X"), seat_id: "s2" },
      ],
      "2026-01-10",
      "2026-02-09",
    );
    expect(h.size).toBe(0);
  });
});
