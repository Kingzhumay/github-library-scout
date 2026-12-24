import { describe, expect, it } from "vitest";
import {
  activeSubscriptions,
  expiryEndOfDayIST,
  monthRevenue,
  revenueTotal,
  sortAnnouncements,
  subscriptionEnd,
  subscriptionStart,
  trialCount,
  unreadCount,
  type RevenueRow,
} from "@/lib/income-helpers";

const rows: RevenueRow[] = [
  {
    org_id: "a",
    type: "paid",
    mode: "upi",
    amount: "499.00",
    start_date: "2026-12-01",
    created_at: "2026-12-01T05:00:00Z",
  },
  {
    org_id: "b",
    type: "paid",
    mode: "cash",
    amount: 299,
    start_date: "2026-11-01",
    created_at: "2026-11-01T05:00:00Z",
  },
  {
    org_id: "c",
    type: "free_trial",
    mode: "free",
    amount: 0,
    start_date: "2026-12-10",
    created_at: "2026-12-10T05:00:00Z",
  },
  {
    org_id: "a",
    type: "paid_trial",
    mode: "upi",
    amount: 99,
    start_date: "2026-12-20",
    created_at: "2026-11-30T19:00:00Z",
  },
];

describe("revenue helpers", () => {
  it("sums only UPI and cash", () => {
    expect(revenueTotal(rows)).toBe(897);
    expect(revenueTotal([{ mode: "free", amount: 500 }])).toBe(0);
  });
  it("uses the IST calendar month", () => {
    // 2026-11-30T19:00Z is 1 Dec 00:30 in India
    expect(monthRevenue(rows, "2026-12")).toBe(598);
    expect(monthRevenue(rows, "2026-11")).toBe(299);
  });
});

describe("subscription counts", () => {
  const orgs = [
    { id: "a", plan_expiry: "2027-01-20" },
    { id: "b", plan_expiry: "2026-12-01" },
    { id: "c", plan_expiry: "2026-12-25" },
    { id: "d", plan_expiry: null },
  ];
  it("counts orgs with expiry today or later", () => {
    expect(activeSubscriptions(orgs, "2026-12-25")).toBe(2);
  });
  it("counts running trials by latest history entry", () => {
    expect(trialCount(orgs, rows, "2026-12-25")).toBe(2);
    expect(trialCount(orgs, rows, "2026-12-26")).toBe(1);
  });
});

describe("dates and announcements", () => {
  it("starts after a running plan, or today", () => {
    expect(subscriptionStart("2026-12-31", "2026-12-25")).toBe("2027-01-01");
    expect(subscriptionStart("2026-12-01", "2026-12-25")).toBe("2026-12-25");
    expect(subscriptionStart(null, "2026-12-25")).toBe("2026-12-25");
    expect(subscriptionEnd("2027-01-01", 30)).toBe("2027-01-30");
  });
  it("ends expiry at IST midnight", () => {
    expect(expiryEndOfDayIST("2027-01-05")).toBe("2027-01-05T23:59:59+05:30");
    expect(expiryEndOfDayIST("")).toBeNull();
  });
  it("puts pinned first and counts unread", () => {
    const list = [
      { id: "1", pinned: false, created_at: "2026-12-24T00:00:00Z" },
      { id: "2", pinned: true, created_at: "2026-12-01T00:00:00Z" },
      { id: "3", pinned: false, created_at: "2026-12-25T00:00:00Z" },
    ];
    expect(sortAnnouncements(list).map((a) => a.id)).toEqual(["2", "3", "1"]);
    expect(unreadCount(list, new Set(["2"]))).toBe(2);
  });
});
