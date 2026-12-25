import { describe, expect, it } from "vitest";
import {
  bookingErrorCode,
  bookingTotal,
  defaultEndDate,
  dueBadge,
  formatINR,
  freezeDays,
  monthStart,
  needsAttention,
  receiptVars,
  slotMask,
  toAmount,
  toggleBit,
  totalPending,
  whatsappUrl,
} from "@/lib/booking-helpers";
import { ownerTabs } from "@/lib/nav";

describe("booking helpers", () => {
  it("builds slot masks from shift bits", () => {
    expect(slotMask([1, 4])).toBe(5);
    expect(slotMask([1, 2, 4, 8])).toBe(15);
    expect(slotMask([])).toBe(0);
    expect(slotMask([3, 16])).toBe(0);
    expect(toggleBit([1, 4], 2)).toEqual([1, 2, 4]);
    expect(toggleBit([1, 4], 4)).toEqual([1]);
  });

  it("defaults the end date to one month minus a day", () => {
    expect(defaultEndDate("2026-01-01")).toBe("2026-01-31");
    expect(defaultEndDate("2026-01-15")).toBe("2026-02-14");
    expect(defaultEndDate("2026-01-31")).toBe("2026-02-27");
    expect(defaultEndDate("2026-12-25")).toBe("2027-01-24");
  });

  it("handles money", () => {
    expect(toAmount("1,200")).toBe(1200);
    expect(toAmount("-5")).toBe(0);
    expect(toAmount("abc")).toBe(0);
    expect(bookingTotal({ fee: 800, locker_fee: 100, discount: 50 })).toBe(850);
    expect(formatINR(125000)).toBe("₹1,25,000");
    expect(totalPending([{ balance_due: 500 }, { balance_due: -100 }, { balance_due: 250 }])).toBe(
      750,
    );
  });

  it("chooses due badges and attention rows", () => {
    expect(dueBadge({ days_left: -2, balance_due: 0 }, 3)).toBe("overdue");
    expect(dueBadge({ days_left: 2, balance_due: 0 }, 3)).toBe("expiring");
    expect(dueBadge({ days_left: 20, balance_due: 100 }, 3)).toBe("due");
    expect(dueBadge({ days_left: 20, balance_due: 0 }, 3)).toBe("ok");
    expect(needsAttention({ status: "active", days_left: 10, balance_due: 1 })).toBe(true);
    expect(needsAttention({ status: "active", days_left: 0, balance_due: 0 })).toBe(true);
    expect(needsAttention({ status: "ended", days_left: -5, balance_due: 100 })).toBe(false);
  });

  it("counts freeze days inclusively and finds month start", () => {
    expect(freezeDays("2026-03-01", "2026-03-01")).toBe(1);
    expect(freezeDays("2026-03-01", "2026-03-10")).toBe(10);
    expect(monthStart("2026-12-25")).toBe("2026-12-01");
  });

  it("maps database errors", () => {
    expect(bookingErrorCode({ message: "LP_SEAT_OVERLAP: seat already booked" })).toBe(
      "LP_SEAT_OVERLAP",
    );
    expect(bookingErrorCode({ message: "LP_GENERAL_FULL: no general seats left" })).toBe(
      "LP_GENERAL_FULL",
    );
    expect(bookingErrorCode({ code: "42501", message: "" })).toBe("LOCKED");
    expect(bookingErrorCode(null)).toBe("FAILED");
  });

  it("formats receipt values and WhatsApp links", () => {
    expect(
      receiptVars({
        name: "Ravi",
        library: "Gyan",
        amount: 1500,
        mode: "upi",
        date: "25 Dec 2026",
        invoice: "LIB1-0001",
      }),
    ).toEqual({
      name: "Ravi",
      library: "Gyan",
      amount: "₹1,500",
      mode: "UPI",
      date: "25 Dec 2026",
      invoice: "LIB1-0001",
    });
    expect(whatsappUrl("98765 43210", "Hi ₹")).toBe(
      "https://wa.me/919876543210?text=Hi%20%E2%82%B9",
    );
    expect(whatsappUrl(null, "x")).toBe("https://wa.me/?text=x");
    // Numbers saved with 0, +91 or 0091 in front still open the right chat.
    for (const n of ["098765 43210", "+91 98765-43210", "0091 9876543210", "919876543210"])
      expect(whatsappUrl(n, "x")).toBe("https://wa.me/919876543210?text=x");
    // Not a real mobile number: open WhatsApp's contact picker instead of an error.
    expect(whatsappUrl("12345", "x")).toBe("https://wa.me/?text=x");
    expect(whatsappUrl("0123456789", "x")).toBe("https://wa.me/?text=x");
  });

  it("shows the live Fees badge only when something needs attention", () => {
    expect(ownerTabs(0).find((t) => t.to === "/app/fees")?.badge).toBeUndefined();
    expect(ownerTabs(4).find((t) => t.to === "/app/fees")?.badge).toBe(4);
  });
});
