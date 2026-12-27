import { describe, expect, it } from "vitest";
import {
  byCategory,
  categoryKey,
  currentShiftBit,
  groupByDate,
  nowISTTime,
  occupancyRate,
  occupiedSeats,
  planWarning,
  sumAmounts,
} from "@/lib/home-helpers";
import type { ShiftRow } from "@/lib/seat-helpers";

const shifts: Pick<ShiftRow, "bit" | "start_time" | "end_time">[] = [
  { bit: 1, start_time: "06:00:00", end_time: "12:00:00" },
  { bit: 2, start_time: "12:00:00", end_time: "18:00:00" },
  { bit: 4, start_time: "22:00:00", end_time: "02:00:00" },
];

describe("home helpers", () => {
  it("finds the running shift, including overnight shifts", () => {
    expect(currentShiftBit(shifts, "07:30")).toBe(1);
    expect(currentShiftBit(shifts, "12:00")).toBe(2);
    expect(currentShiftBit(shifts, "23:15")).toBe(4);
    expect(currentShiftBit(shifts, "01:00")).toBe(4);
    expect(currentShiftBit(shifts, "19:00")).toBeNull();
  });

  it("converts to IST time", () => {
    expect(nowISTTime(new Date("2026-12-24T19:45:00Z"))).toBe("01:15");
  });

  it("counts distinct occupied seats for a shift", () => {
    const b = [
      { seat_id: "a", slot_mask: 1 },
      { seat_id: "a", slot_mask: 2 },
      { seat_id: "b", slot_mask: 3 },
      { seat_id: null, slot_mask: 1 },
    ];
    expect(occupiedSeats(b, 1)).toBe(2);
    expect(occupiedSeats(b, 4)).toBe(0);
    expect(occupiedSeats(b, null)).toBe(2);
  });

  it("computes occupancy percent safely", () => {
    expect(occupancyRate(15, 40)).toBe(38);
    expect(occupancyRate(5, 0)).toBe(0);
    expect(occupancyRate(50, 40)).toBe(100);
  });

  it("warns when the plan is expired or within 7 days", () => {
    expect(planWarning(null, "2026-12-25")).toBe("expired");
    expect(planWarning("2026-12-24", "2026-12-25")).toBe("expired");
    expect(planWarning("2026-12-25", "2026-12-25")).toBe("soon");
    expect(planWarning("2027-01-01", "2026-12-25")).toBe("soon");
    expect(planWarning("2027-01-02", "2026-12-25")).toBeNull();
  });

  it("sums and groups expenses", () => {
    const rows = [
      { category: "rent", amount: 5000, spent_on: "2026-12-24" },
      { category: "tea", amount: "120.50", spent_on: "2026-12-24" },
      { category: "misc", amount: 30, spent_on: "2026-12-20" },
    ] as { category: string; amount: number; spent_on: string }[];
    expect(sumAmounts(rows)).toBe(5150.5);
    expect(categoryKey("misc")).toBe("other");
    expect(byCategory(rows).map((r) => r.category)).toEqual(["rent", "tea", "other"]);
    expect(groupByDate(rows).map((g) => [g.date, g.rows.length])).toEqual([
      ["2026-12-24", 2],
      ["2026-12-20", 1],
    ]);
  });
});

import { morningDue } from "@/lib/home-helpers";
describe("morning due list", () => {
  it("keeps today/overdue, most overdue first", () => {
    const r = (id: string, d: number, bal: number) => ({
      booking_id: id,
      days_left: d,
      balance_due: bal,
    });
    expect(
      morningDue([r("a", 2, 100), r("b", 0, 0), r("c", -5, 300), r("d", -5, 900)]).map(
        (x) => x.booking_id,
      ),
    ).toEqual(["d", "c", "b", "a"]);
  });
});
