import { describe, expect, it } from "vitest";
import { bookedMasks, freeSeatsFor, seatListLabel, waitlistMessage } from "@/lib/waitlist-helpers";

const seats = [
  { id: "a", seat_no: "10" },
  { id: "b", seat_no: "2" },
  { id: "c", seat_no: "3" },
];

describe("waitlist helpers", () => {
  it("finds seats free for the wanted shifts", () => {
    const booked = bookedMasks([
      { seat_id: "a", slot_mask: 1 },
      { seat_id: "a", slot_mask: 2 },
      { seat_id: "b", slot_mask: 1 },
      { seat_id: null, slot_mask: 3 },
    ]);
    expect(freeSeatsFor(seats, booked, 2, 3).map((s) => s.seat_no)).toEqual(["2", "3"]);
    expect(freeSeatsFor(seats, booked, 3, 3).map((s) => s.seat_no)).toEqual(["3"]);
    // any shift: a is full (1|2 = all bits 3), b and c have room
    expect(freeSeatsFor(seats, booked, null, 3).map((s) => s.seat_no)).toEqual(["2", "3"]);
  });
  it("labels and messages", () => {
    expect(seatListLabel(seats, 2)).toBe("10, 2 +1");
    const m = waitlistMessage(
      { name: "Riya", library: "Gyan", seats: "4", shifts: "Morning" },
      "hinglish",
    );
    expect(m).toContain("Riya");
    expect(m).toContain("(4)");
    expect(m).toContain("*Gyan*");
  });
});
