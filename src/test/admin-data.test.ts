import { describe, expect, it } from "vitest";
import { addDays, extendFrom, libraryStatus, planInput, todayIST } from "@/lib/admin-data";

describe("admin data helpers", () => {
  it("uses India date for today", () => {
    expect(todayIST(new Date("2026-12-24T19:00:00Z"))).toBe("2026-12-25");
    expect(todayIST(new Date("2026-12-24T18:00:00Z"))).toBe("2026-12-24");
  });
  it("matches org_writable: suspended, then missing/past expiry is expired", () => {
    const today = "2026-12-24";
    expect(libraryStatus({ suspended: true, plan_expiry: "2027-01-01" }, today)).toBe("suspended");
    expect(libraryStatus({ suspended: false, plan_expiry: null }, today)).toBe("expired");
    expect(libraryStatus({ suspended: false, plan_expiry: "2026-12-23" }, today)).toBe("expired");
    expect(libraryStatus({ suspended: false, plan_expiry: today }, today)).toBe("active");
  });
  it("extends from current expiry, or from today when already expired", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(extendFrom("2027-01-10", 30, "2026-12-24")).toBe("2027-02-09");
    expect(extendFrom("2026-12-01", 30, "2026-12-24")).toBe("2027-01-23");
    expect(extendFrom(null, 30, "2026-12-24")).toBe("2027-01-23");
  });
  it("validates plan edits", () => {
    const ok = { name: "Basic", price: "499", max_seats: "50", max_branches: "1", max_shifts: "4" };
    expect(planInput.safeParse(ok).success).toBe(true);
    expect(planInput.safeParse({ ...ok, max_shifts: "5" }).success).toBe(false);
    expect(planInput.safeParse({ ...ok, price: "-1" }).success).toBe(false);
    expect(planInput.safeParse({ ...ok, name: "a" }).success).toBe(false);
  });
});

describe("reduce expiry", () => {
  it("moves the expiry earlier by days", async () => {
    const { reduceFrom } = await import("@/lib/admin-data");
    expect(reduceFrom("2027-01-31", 10)).toBe("2027-01-21");
    expect(reduceFrom("2027-03-01", 1)).toBe("2027-02-28");
    expect(reduceFrom(null, 5)).toBeNull();
    expect(reduceFrom("2027-01-31", 0)).toBeNull();
  });
  it("only accepts a date before the current expiry", async () => {
    const { isValidReduce } = await import("@/lib/admin-data");
    expect(isValidReduce("2027-01-31", "2027-01-30")).toBe(true);
    expect(isValidReduce("2027-01-31", "2027-01-31")).toBe(false);
    expect(isValidReduce("2027-01-31", "2027-02-05")).toBe(false);
    expect(isValidReduce(null, "2027-01-01")).toBe(false);
    expect(isValidReduce("2027-01-31", "")).toBe(false);
  });
});
