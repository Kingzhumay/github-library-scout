import { describe, expect, it } from "vitest";
import {
  bitsInMask,
  bulkSeatNos,
  compareSeatNo,
  daysLeft,
  freeBits,
  fullMask,
  joinWifi,
  seatPeople,
  seatState,
  setupErrorCode,
  splitWifi,
  type BookingRow,
} from "@/lib/seat-helpers";

const today = "2026-12-24";
const bk = (p: Partial<BookingRow>): BookingRow => ({
  id: "b",
  seat_id: "s1",
  slot_mask: 1,
  start_date: "2026-12-01",
  end_date: "2026-12-31",
  student: { name: "Ravi Kumar" },
  ...p,
});

describe("shift masks", () => {
  it("splits and combines bits", () => {
    expect(bitsInMask(5)).toEqual([1, 4]);
    expect(bitsInMask(15)).toEqual([1, 2, 4, 8]);
    expect(fullMask([{ bit: 1 }, { bit: 2 }, { bit: 4 }])).toBe(7);
  });
  it("offers only unused bits, keeping the edited one", () => {
    expect(freeBits([{ bit: 1 }, { bit: 4 }])).toEqual([2, 8]);
    expect(freeBits([{ bit: 1 }, { bit: 4 }], 4)).toEqual([2, 4, 8]);
  });
});

describe("seat grid status", () => {
  it("is free with no current booking for the filter", () => {
    expect(seatState("s1", [], "all", 7, today).kind).toBe("free");
    expect(seatState("s1", [bk({ slot_mask: 1 })], 2, 7, today).kind).toBe("free");
    expect(seatState("s1", [bk({ start_date: "2026-12-25" })], "all", 7, today).kind).toBe("free");
  });
  it("is booked in the matching shift and partial in all-day view", () => {
    const morning = [bk({ slot_mask: 1 })];
    expect(seatState("s1", morning, 1, 7, today)).toMatchObject({ kind: "booked", partial: false });
    expect(seatState("s1", morning, "all", 7, today)).toMatchObject({
      kind: "booked",
      partial: true,
    });
    const both = [bk({ slot_mask: 1 }), bk({ id: "b2", slot_mask: 6 })];
    expect(seatState("s1", both, "all", 7, today)).toMatchObject({
      kind: "booked",
      partial: false,
    });
  });
  it("counts days left", () => {
    expect(daysLeft("2026-12-31", today)).toBe(7);
    expect(daysLeft(today, today)).toBe(0);
  });
});

describe("seat numbers", () => {
  it("bulk generates and skips existing", () => {
    expect(bulkSeatNos("", 1, 5, ["2", "4"])).toEqual(["1", "3", "5"]);
    expect(bulkSeatNos("Seat-", 1, 3, ["seat-2"])).toEqual(["Seat-1", "Seat-3"]);
  });
  it("sorts naturally", () => {
    expect(["10", "2", "1"].sort(compareSeatNo)).toEqual(["1", "2", "10"]);
    expect(["A10", "A2"].sort(compareSeatNo)).toEqual(["A2", "A10"]);
  });
});

describe("misc", () => {
  it("round-trips wifi text", () => {
    expect(splitWifi(joinWifi("Lib", "pass123"))).toEqual({ network: "Lib", password: "pass123" });
    expect(joinWifi(" ", "")).toBeNull();
    expect(splitWifi(null)).toEqual({ network: "", password: "" });
  });
  it("maps database errors", () => {
    expect(setupErrorCode({ message: "LP_LIMIT_SEATS: plan allows 50 seat(s)" })).toBe(
      "LP_LIMIT_SEATS",
    );
    expect(setupErrorCode({ message: "LP_LIMIT_SHIFTS: x" })).toBe("LP_LIMIT_SHIFTS");
    expect(setupErrorCode({ code: "23505", message: "dup" })).toBe("DUPLICATE");
    expect(setupErrorCode({ code: "42501", message: "" })).toBe("LOCKED");
    expect(setupErrorCode(new Error("x"))).toBe("FAILED");
  });
});

describe("seatPeople (Step 13E-2c)", () => {
  const b = (id: string, student: string, mask: number, end: string) => ({
    id,
    seat_id: "s1",
    student_id: student,
    slot_mask: mask,
    start_date: "2026-12-01",
    end_date: end,
    student: { name: student },
  });
  it("one per student, morning shift first", () => {
    const out = seatPeople([
      b("2", "evening", 4, "2027-01-05"),
      b("1", "morning", 1, "2027-01-20"),
    ]);
    expect(out.map((x) => x.student_id)).toEqual(["morning", "evening"]);
  });
  it("same student twice → the booking ending last", () => {
    const out = seatPeople([b("1", "a", 1, "2027-01-01"), b("2", "a", 1, "2027-02-01")]);
    expect(out.map((x) => x.id)).toEqual(["2"]);
  });
});
