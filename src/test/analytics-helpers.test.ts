import { describe, expect, it } from "vitest";
import {
  avgSeatRevenue,
  bookedSeatCount,
  examBreakdown,
  filterPayments,
  lastMonths,
  leftInRange,
  modeSplit,
  monthEnd,
  monthlyTrend,
  netProfit,
  newAdmissions,
  planAllowsAnalytics,
  rangeBounds,
  shiftMonth,
  shiftOccupancy,
  total,
  trendMax,
  type AnalyticsPayment,
  type AnalyticsStudent,
} from "@/lib/analytics-helpers";

describe("date ranges (IST dates)", () => {
  it("shifts months across years", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-12", -5)).toBe("2026-07");
  });

  it("knows month ends incl. leap February", () => {
    expect(monthEnd("2028-02")).toBe("2028-02-29");
    expect(monthEnd("2026-11")).toBe("2026-11-30");
  });

  it("builds bounds for each range", () => {
    const today = "2026-12-25";
    expect(rangeBounds("this", today)).toEqual({ from: "2026-12-01", to: today });
    expect(rangeBounds("last", today)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(rangeBounds("3m", today)).toEqual({ from: "2026-10-01", to: today });
    expect(rangeBounds("6m", today)).toEqual({ from: "2026-07-01", to: today });
    expect(rangeBounds("last", "2027-01-05")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });

  it("lists the last 6 months oldest first", () => {
    expect(lastMonths("2026-03-10")).toEqual([
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
  });
});

const payments: AnalyticsPayment[] = [
  { amount: "500.00", mode: "cash", paid_on: "2026-12-02" },
  { amount: 1500, mode: "upi", paid_on: "2026-12-20" },
  { amount: 800, mode: "upi", paid_on: "2026-11-15" },
];

describe("money", () => {
  it("filters by range and totals string amounts", () => {
    const dec = filterPayments(payments, "2026-12-01", "2026-12-31");
    expect(dec).toHaveLength(2);
    expect(total(dec)).toBe(2000);
  });

  it("net profit sign", () => {
    expect(netProfit(2000, 750)).toEqual({ net: 1250, positive: true });
    expect(netProfit(100, 300)).toEqual({ net: -200, positive: false });
  });

  it("cash/UPI split adds to 100", () => {
    const s = modeSplit(payments.slice(0, 2));
    expect(s).toEqual({ cash: 500, upi: 1500, cashPct: 25, upiPct: 75 });
    expect(modeSplit([])).toEqual({ cash: 0, upi: 0, cashPct: 0, upiPct: 0 });
    const third = modeSplit([
      { amount: 1, mode: "cash" },
      { amount: 2, mode: "upi" },
    ]);
    expect(third.cashPct + third.upiPct).toBe(100);
  });

  it("average per booked seat", () => {
    expect(avgSeatRevenue(10000, 3)).toBe(3333);
    expect(avgSeatRevenue(10000, 0)).toBe(0);
    expect(bookedSeatCount([{ seat_id: "a" }, { seat_id: "a" }, { seat_id: null }])).toBe(1);
  });

  it("monthly trend groups payments and expenses", () => {
    const trend = monthlyTrend(
      payments,
      [
        { amount: "300", spent_on: "2026-12-05" },
        { amount: 50, spent_on: "2026-01-01" },
      ],
      ["2026-11", "2026-12"],
    );
    expect(trend).toEqual([
      { month: "2026-11", collected: 800, spent: 0 },
      { month: "2026-12", collected: 2000, spent: 300 },
    ]);
    expect(trendMax(trend)).toBe(2000);
    expect(trendMax([])).toBe(1);
  });
});

const students: AnalyticsStudent[] = [
  { joined_on: "2026-12-03", status: "active", target_exam: "upsc" },
  { joined_on: "2026-11-10", status: "active", target_exam: " UPSC " },
  { joined_on: "2026-12-10", status: "active", target_exam: "SSC" },
  { joined_on: "2026-12-11", status: "active", target_exam: null },
  { joined_on: "2026-10-01", status: "left", target_exam: "NEET" },
];

describe("students", () => {
  it("counts new admissions in range", () => {
    expect(newAdmissions(students, "2026-12-01", "2026-12-31")).toBe(3);
  });

  it("counts distinct left students overlapping the range", () => {
    const rows = [
      { student_id: "s1", start_date: "2026-11-20", end_date: "2026-12-19" },
      { student_id: "s1", start_date: "2026-12-20", end_date: "2027-01-19" },
      { student_id: "s2", start_date: "2026-10-01", end_date: "2026-10-31" },
    ];
    expect(leftInRange(rows, "2026-12-01", "2026-12-31")).toBe(1);
    expect(leftInRange(rows, "2026-10-01", "2026-12-31")).toBe(2);
    // s1 was booked again, so only s2 counts as left.
    expect(leftInRange(rows, "2026-10-01", "2026-12-31", ["s1"])).toBe(1);
    expect(leftInRange(rows, "2026-12-01", "2026-12-31", ["s1"])).toBe(0);
  });

  it("exam breakdown of active students, case-insensitive, blank last", () => {
    expect(examBreakdown(students)).toEqual([
      { exam: "UPSC", count: 2, pct: 50 },
      { exam: "SSC", count: 1, pct: 25 },
      { exam: null, count: 1, pct: 25 },
    ]);
    expect(examBreakdown([])).toEqual([]);
  });
});

describe("shift occupancy", () => {
  it("counts seats per shift bit", () => {
    const shifts = [
      { bit: 2 as const, name: "Evening" },
      { bit: 1 as const, name: "Morning" },
    ];
    const bookings = [
      { seat_id: "a", slot_mask: 3 },
      { seat_id: "b", slot_mask: 1 },
      { seat_id: null, slot_mask: 1 },
    ];
    expect(shiftOccupancy(shifts, bookings, 4)).toEqual([
      { bit: 1, name: "Morning", occupied: 2, pct: 50 },
      { bit: 2, name: "Evening", occupied: 1, pct: 25 },
    ]);
    expect(shiftOccupancy(shifts, bookings, 0)[0]!.pct).toBe(0);
  });
});

describe("plan gate", () => {
  it("allows when the key is missing, blocks only when false", () => {
    expect(planAllowsAnalytics({})).toBe(true);
    expect(planAllowsAnalytics(null)).toBe(true);
    expect(planAllowsAnalytics({ analytics: true })).toBe(true);
    expect(planAllowsAnalytics({ analytics: false })).toBe(false);
  });
});
