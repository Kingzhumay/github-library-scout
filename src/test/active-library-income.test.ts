import { describe, expect, it } from "vitest";
import { activeLibraryIncome, backfillStart, subscriptionEnd } from "@/lib/income-helpers";

const orgs = [
  { id: "a", name: "Alpha", owner_name: "A", plan_id: "p1", plan_expiry: "2027-01-20" },
  { id: "b", name: "Beta", owner_name: "B", plan_id: "p1", plan_expiry: "2027-02-01" },
  { id: "c", name: "Gamma", owner_name: "C", plan_id: null, plan_expiry: "2026-12-01" },
  { id: "d", name: "Delta", owner_name: "D", plan_id: "p9", plan_expiry: "2027-01-05" },
];
const plans = [{ id: "p1", name: "Basic", price: "499" }];

describe("activeLibraryIncome", () => {
  const rows = [
    { org_id: "a", mode: "upi" as const, amount: "499", created_at: "2026-12-01T10:00:00Z" },
    { org_id: "a", mode: "cash" as const, amount: 100, created_at: "2026-12-20T10:00:00Z" },
    { org_id: "a", mode: "free" as const, amount: 0, created_at: "2026-12-21T10:00:00Z" },
    { org_id: "b", mode: "free" as const, amount: 0, created_at: "2026-12-02T10:00:00Z" },
    { org_id: "c", mode: "upi" as const, amount: 499, created_at: "2026-11-02T10:00:00Z" },
  ];
  const list = activeLibraryIncome(orgs, rows, plans, "2026-12-27");

  it("keeps only running plans, unpaid first", () => {
    expect(list.map((l) => l.id)).toEqual(["b", "d", "a"]);
  });
  it("counts only UPI and cash", () => {
    const a = list.find((l) => l.id === "a")!;
    expect(a.paid).toBe(599);
    expect(a.lastPaidAt).toBe("2026-12-20T10:00:00Z");
    expect(list.find((l) => l.id === "b")!.paid).toBe(0);
  });
  it("shows the plan when known", () => {
    expect(list.find((l) => l.id === "a")!.plan_price).toBe(499);
    expect(list.find((l) => l.id === "d")!.plan_name).toBeNull();
  });
});

describe("backfillStart", () => {
  it("ends on the current expiry", () => {
    const s = backfillStart("2027-01-20", 30);
    expect(s).toBe("2026-12-22");
    expect(subscriptionEnd(s, 30)).toBe("2027-01-20");
  });
});
