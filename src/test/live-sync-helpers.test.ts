import { describe, expect, it } from "vitest";
import {
  BACK_AFTER_MS,
  changedLists,
  countRose,
  justUnlocked,
  onReturn,
  ROOTS_FOR_LIST,
  rootsFor,
} from "@/lib/live-sync-helpers";
import { VERSION_LISTS, type Versions } from "@/lib/version-cache";

const v = (p: Partial<Versions> = {}): Versions => ({
  students: 1,
  bookings: 1,
  payments: 1,
  seats: 1,
  shifts: 1,
  fee_plans: 1,
  expenses: 1,
  waitlist: 1,
  announcements: 1,
  ...p,
});

describe("changedLists (Step 6.4)", () => {
  it("first check or odd input changes nothing", () => {
    expect(changedLists(null, v())).toEqual([]);
    expect(changedLists(v(), null)).toEqual([]);
  });
  it("finds only the lists whose version moved (up or down)", () => {
    expect(changedLists(v(), v())).toEqual([]);
    expect(changedLists(v(), v({ payments: 2, waitlist: 0 }))).toEqual(["payments", "waitlist"]);
  });
});

describe("rootsFor", () => {
  it("a fee refreshes payments, dues, analytics, students chips, refunds — not expenses", () => {
    const r = rootsFor(["payments"]);
    expect(r).toEqual(expect.arrayContaining(["payments", "dues", "analytics", "students"]));
    expect(r).not.toContain("expenses");
  });
  it("unique roots for several lists, nothing for none", () => {
    const r = rootsFor(["bookings", "seats"]);
    expect(new Set(r).size).toBe(r.length);
    expect(rootsFor([])).toEqual([]);
  });
  it("every version list refreshes at least its own screen", () => {
    for (const l of VERSION_LISTS) expect(ROOTS_FOR_LIST[l].length).toBeGreaterThan(0);
    expect(rootsFor(["fee_plans"])).toEqual(["fee-plans"]);
  });
});

describe("onReturn", () => {
  it("quick app switch refreshes nothing for an open library", () => {
    expect(onReturn(30_000, false)).toEqual({ all: false, lock: false });
  });
  it("2+ min away refreshes everything on screen", () => {
    expect(onReturn(BACK_AFTER_MS, false)).toEqual({ all: true, lock: false });
    expect(onReturn(BACK_AFTER_MS + 1, true)).toEqual({ all: true, lock: false });
  });
  it("locked library re-checks the lock on every return", () => {
    expect(onReturn(5_000, true)).toEqual({ all: false, lock: true });
  });
});

describe("justUnlocked / countRose", () => {
  it("tone only when a known lock opens", () => {
    expect(justUnlocked(true, false)).toBe(true);
    expect(justUnlocked(null, false)).toBe(false);
    expect(justUnlocked(false, false)).toBe(false);
    expect(justUnlocked(false, true)).toBe(false);
  });
  it("super admin tone only when the pending count goes up after the first load", () => {
    expect(countRose(null, 3)).toBe(false);
    expect(countRose(2, 3)).toBe(true);
    expect(countRose(3, 3)).toBe(false);
    expect(countRose(3, 2)).toBe(false);
  });
});
