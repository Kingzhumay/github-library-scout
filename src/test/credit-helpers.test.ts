import { describe, expect, it } from "vitest";
import {
  bookingDays,
  creditSources,
  overlappingActive,
  planPayments,
  spreadCredit,
  totalCredit,
  unusedPaid,
  usedDays,
  usedValue,
  type CreditBooking,
} from "@/lib/credit-helpers";

const b = (over: Partial<CreditBooking> = {}): CreditBooking => ({
  booking_id: "b1",
  seat_id: "s1",
  slot_mask: 7,
  start_date: "2026-12-25",
  end_date: "2027-01-24",
  status: "left",
  total_due: 1240,
  paid: 1240,
  ...over,
});

describe("used days and value", () => {
  it("counts the booking length inclusively", () => {
    expect(bookingDays(b())).toBe(31);
  });
  it("same-day leave uses nothing", () => {
    expect(usedDays(b(), "2026-12-25")).toBe(0);
    expect(unusedPaid(b(), "2026-12-25")).toBe(1240);
  });
  it("is pro-rata mid-season", () => {
    expect(usedDays(b(), "2027-01-04")).toBe(10);
    expect(usedValue(b(), "2027-01-04")).toBe(400);
    expect(unusedPaid(b(), "2027-01-04")).toBe(840);
  });
  it("is fully used after the end date and never negative", () => {
    expect(usedDays(b(), "2027-03-01")).toBe(31);
    expect(unusedPaid(b(), "2027-03-01")).toBe(0);
    expect(unusedPaid(b({ paid: 100 }), "2027-01-04")).toBe(0);
  });
  it("keeps overpaid money as credit", () => {
    expect(unusedPaid(b({ paid: 2480 }), "2027-03-01")).toBe(1240);
  });
});

describe("credit sources", () => {
  const rows = [
    b({ booking_id: "old", start_date: "2026-11-01", end_date: "2026-11-30", paid: 0 }),
    b({ booking_id: "left" }),
    b({ booking_id: "active", status: "active" }),
    b({
      booking_id: "ended",
      status: "ended",
      start_date: "2026-12-20",
      end_date: "2027-01-19",
      total_due: 310,
      paid: 310,
    }),
  ];
  it("only closed bookings with unused money, newest first", () => {
    const s = creditSources(rows, "2026-12-25");
    expect(s.map((r) => r.booking_id)).toEqual(["left", "ended"]);
    expect(s[0]!.credit).toBe(1240);
    expect(s[1]!.credit).toBe(260);
    expect(totalCredit(s)).toBe(1500);
  });
  it("skips the target booking", () => {
    expect(creditSources(rows, "2026-12-25", "left").map((r) => r.booking_id)).toEqual(["ended"]);
  });
  it("spreads an amount newest first", () => {
    const s = creditSources(rows, "2026-12-25");
    expect(spreadCredit(s, 1300)).toEqual([
      { booking_id: "left", take: 1240 },
      { booking_id: "ended", take: 60 },
    ]);
    expect(spreadCredit(s, 0)).toEqual([]);
  });
});

describe("overlap", () => {
  it("finds active bookings on the same dates", () => {
    const rows = [
      b({ booking_id: "a", status: "active" }),
      b({ booking_id: "l", status: "left" }),
      b({
        booking_id: "later",
        status: "active",
        start_date: "2027-02-01",
        end_date: "2027-02-28",
      }),
    ];
    expect(overlappingActive(rows, "2027-01-10", "2027-01-31").map((r) => r.booking_id)).toEqual([
      "a",
    ]);
  });
});

describe("planPayments", () => {
  const pays = [
    { id: "p2", amount: 700 },
    { id: "p1", amount: "500" },
  ];
  it("moves whole rows that fit", () => {
    expect(planPayments(pays, 1200)).toEqual({ whole: ["p2", "p1"], split: null, covered: 1200 });
  });
  it("splits the last row and keeps the sum", () => {
    const p = planPayments(pays, 900);
    expect(p).toEqual({ whole: ["p2"], split: { id: "p1", keep: 300, take: 200 }, covered: 900 });
  });
  it("never takes more than was paid", () => {
    expect(planPayments(pays, 5000).covered).toBe(1200);
    expect(planPayments([], 100).covered).toBe(0);
  });
});
