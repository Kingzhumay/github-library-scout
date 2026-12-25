import { describe, expect, it } from "vitest";
import { rollbackExpiry } from "@/lib/income-helpers";

const entry = { start_date: "2026-12-01", end_date: "2026-12-31" };

describe("rollbackExpiry", () => {
  it("goes back to the previous entry's end date", () => {
    expect(rollbackExpiry("2026-12-31", entry, ["2026-11-30", "2026-10-31"])).toBe("2026-11-30");
  });
  it("goes to the day before when no entries remain", () => {
    expect(rollbackExpiry("2026-12-31", entry, [])).toBe("2026-11-30");
  });
  it("leaves expiry alone when another change set it", () => {
    expect(rollbackExpiry("2027-01-15", entry, ["2026-11-30"])).toBeNull();
  });
  it("leaves expiry alone when another entry ends on the same day", () => {
    expect(rollbackExpiry("2026-12-31", entry, ["2026-12-31"])).toBeNull();
  });
});
