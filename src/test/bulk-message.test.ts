import { describe, expect, it } from "vitest";
import {
  SUGGESTED_FILTER,
  amountFor,
  buildRecipients,
  matchesFilter,
  templateKey,
} from "@/lib/bulk-message-helpers";
import { MESSAGE_KEYS } from "@/lib/message-templates";

const today = "2027-01-10";
const students = [
  { id: "a", name: "Asha", phone: "9876543210", joined_on: "2026-11-01" },
  { id: "b", name: "Bilal", phone: null, joined_on: "2027-01-08" },
  { id: "c", name: "Chetan", phone: "9123456789", joined_on: "2026-12-01" },
];
const bookings = [
  {
    student_id: "a",
    seat_id: "s1",
    end_date: "2027-01-12",
    days_left: 2,
    total_due: 800,
    balance_due: 300,
  },
  {
    student_id: "a",
    seat_id: "s2",
    end_date: "2026-12-20",
    days_left: -21,
    total_due: 800,
    balance_due: 0,
  },
  {
    student_id: "c",
    seat_id: null,
    end_date: "2027-01-05",
    days_left: -5,
    total_due: 600,
    balance_due: 600,
  },
];
const seats = new Map([
  ["s1", "12"],
  ["s2", "4"],
]);
const rows = buildRecipients(students, bookings, seats);
const by = (id: string) => rows.find((r) => r.id === id)!;

describe("WhatsApp messages page helpers", () => {
  it("uses the latest active booking and sums unpaid amounts", () => {
    expect(by("a")).toMatchObject({
      seat: "12",
      till: "2027-01-12",
      daysLeft: 2,
      balance: 300,
      fee: 800,
    });
    expect(by("b")).toMatchObject({ seat: null, till: null, daysLeft: null, balance: 0 });
    expect(by("c")).toMatchObject({ seat: null, daysLeft: -5, balance: 600 });
  });
  it("filters students by list", () => {
    const ids = (f: Parameters<typeof matchesFilter>[1]) =>
      rows.filter((r) => matchesFilter(r, f, today, 3)).map((r) => r.id);
    expect(ids("all")).toEqual(["a", "b", "c"]);
    expect(ids("due")).toEqual(["a", "c"]);
    expect(ids("late")).toEqual(["c"]);
    expect(ids("expiring")).toEqual(["a"]);
    expect(ids("new")).toEqual(["b"]);
    expect(ids("noBooking")).toEqual(["b"]);
  });
  it("puts the next fee in advance / renewal messages, the unpaid amount otherwise", () => {
    expect(amountFor(by("a"), "advance")).toBe(800);
    expect(amountFor(by("a"), "renew")).toBe(800);
    expect(amountFor(by("a"), "fee")).toBe(300);
    expect(amountFor(by("c"), "late")).toBe(600);
  });
  it("every type except custom has a saved template and a starting list", () => {
    for (const c of ["fee", "advance", "late", "renew", "welcome", "rules"] as const) {
      expect(MESSAGE_KEYS).toContain(templateKey(c));
    }
    expect(templateKey("custom")).toBeNull();
    expect(SUGGESTED_FILTER.late).toBe("late");
    expect(SUGGESTED_FILTER.welcome).toBe("new");
  });
});
