import { describe, expect, it } from "vitest";
import { adminTabs } from "@/lib/nav";
import {
  filterAdminReferrals,
  summarizeAdminReferrals,
  toAdminReferralRows,
} from "@/lib/referral-helpers";

const raw = [
  {
    id: "r1",
    status: "earned",
    amount: "100.00",
    created_at: "2026-12-20T05:00:00Z",
    earned_at: "2026-12-21T05:00:00Z",
    used_at: null,
    referrer_org_id: "a",
    referred_org_id: "b",
    referrer: {
      id: "a",
      name: "Sunrise Library",
      city: "Surat",
      referral_code: "ABC234",
      deleted_at: null,
    },
    referred: {
      id: "b",
      name: "Moon Study",
      city: "Pune",
      phone: "+91 98765 43210",
      referred_at: "2026-12-19T20:00:00Z",
      deleted_at: null,
    },
  },
  {
    id: "r2",
    status: "pending",
    amount: 100,
    created_at: "2026-12-22T05:00:00Z",
    referrer_org_id: "a",
    referred_org_id: "c",
    referrer: [{ id: "a", name: "Sunrise Library", referral_code: "ABC234" }],
    referred: [
      { id: "c", name: "Star Reading", city: "Surat", deleted_at: "2026-12-24T00:00:00Z" },
    ],
  },
  {
    id: "r3",
    status: "used",
    amount: 100,
    used_at: "2026-12-23T05:00:00Z",
    referrer_org_id: "d",
    referred_org_id: "e",
    referrer: null,
    referred: null,
  },
  { id: "r4", status: "void", amount: 100, referrer_org_id: "f", referred_org_id: "g" },
  { id: "r5", status: "weird", amount: -5, referrer_org_id: "f", referred_org_id: "h" },
];

describe("Super Admin referrals (13E-4b)", () => {
  const rows = toAdminReferralRows(raw);

  it("cleans up joined rows (object or array joins, missing libraries)", () => {
    expect(toAdminReferralRows(null)).toEqual([]);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({
      status: "earned",
      amount: 100,
      joined_at: "2026-12-19T20:00:00Z",
      referrer: { id: "a", name: "Sunrise Library", code: "ABC234", deleted: false },
      referred: { id: "b", name: "Moon Study", city: "Pune" },
    });
    expect(rows[1]!.referred.deleted).toBe(true);
    expect(rows[1]!.joined_at).toBe("2026-12-22T05:00:00Z");
    expect(rows[2]!.referrer).toMatchObject({ id: "d", name: null });
    expect(rows[4]).toMatchObject({ status: "pending", amount: 0 });
  });

  it("summarizes ₹ owed and given, skipping cancelled", () => {
    expect(summarizeAdminReferrals(rows)).toEqual({
      total: 4,
      pending: 2,
      earned: 1,
      used: 1,
      owedAmount: 100,
      usedAmount: 100,
      referrers: 3,
    });
  });

  it("filters by status and searches both libraries, code and phone", () => {
    expect(filterAdminReferrals(rows, "all", "").map((r) => r.id)).toHaveLength(5);
    expect(filterAdminReferrals(rows, "pending", "").map((r) => r.id)).toEqual(["r2", "r5"]);
    expect(filterAdminReferrals(rows, "all", "sunrise").map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(filterAdminReferrals(rows, "all", "moon").map((r) => r.id)).toEqual(["r1"]);
    expect(filterAdminReferrals(rows, "all", "abc234").map((r) => r.id)).toEqual(["r1", "r2"]);
    expect(filterAdminReferrals(rows, "all", "98765").map((r) => r.id)).toEqual(["r1"]);
    expect(filterAdminReferrals(rows, "used", "sunrise")).toEqual([]);
  });

  it("Referrals is a laptop sidebar item, not a phone bottom tab", () => {
    const tab = adminTabs(0).find((x) => x.to === "/admin/referrals");
    expect(tab?.sidebarOnly).toBe(true);
    expect(adminTabs(0).filter((x) => !x.sidebarOnly)).toHaveLength(6);
  });
});
