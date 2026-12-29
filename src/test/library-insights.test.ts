import { describe, expect, it } from "vitest";
import {
  conversionFunnel,
  csvCell,
  daysBetween,
  inactiveDays,
  isExpiringSoon,
  isFollowUpDue,
  isInactive,
  renewalMessage,
  toCsv,
  waTo,
} from "@/lib/library-insights";

const now = new Date("2026-12-27T06:00:00Z"); // 27 Dec IST
const today = "2026-12-27";

describe("isExpiringSoon", () => {
  it("counts plans ending today through 7 days", () => {
    expect(isExpiringSoon({ plan_expiry: "2026-12-27" }, today)).toBe(true);
    expect(isExpiringSoon({ plan_expiry: "2027-01-03" }, today)).toBe(true);
    expect(isExpiringSoon({ plan_expiry: "2027-01-04" }, today)).toBe(false);
    expect(isExpiringSoon({ plan_expiry: "2026-12-26" }, today)).toBe(false);
    expect(isExpiringSoon({ plan_expiry: null }, today)).toBe(false);
    expect(isExpiringSoon({ plan_expiry: "2026-12-28", suspended: true }, today)).toBe(false);
  });
});

describe("inactive", () => {
  const org = { created_at: "2026-11-01T10:00:00Z", plan_expiry: "2027-01-30" };
  it("uses the latest of student, fee and created date", () => {
    const a = {
      org_id: "o",
      last_student_at: "2026-12-01T10:00:00Z",
      last_payment_at: "2026-12-20T10:00:00Z",
    };
    expect(inactiveDays(org, a, now)).toBe(7);
    expect(isInactive(org, a, now)).toBe(false);
  });
  it("flags 15+ days with nothing new", () => {
    const a = { org_id: "o", last_student_at: "2026-12-10T10:00:00Z", last_payment_at: null };
    expect(inactiveDays(org, a, now)).toBe(17);
    expect(isInactive(org, a, now)).toBe(true);
  });
  it("never flags expired or suspended libraries", () => {
    expect(isInactive({ ...org, plan_expiry: "2026-12-01" }, undefined, now)).toBe(false);
    expect(isInactive({ ...org, suspended: true }, undefined, now)).toBe(false);
  });
  it("gives a new library its first 15 days", () => {
    expect(isInactive({ ...org, created_at: "2026-12-20T10:00:00Z" }, undefined, now)).toBe(false);
  });
});

describe("follow-up and dates", () => {
  it("due on or before today", () => {
    expect(isFollowUpDue({ follow_up_on: "2026-12-27" }, today)).toBe(true);
    expect(isFollowUpDue({ follow_up_on: "2026-12-28" }, today)).toBe(false);
    expect(isFollowUpDue({ follow_up_on: null }, today)).toBe(false);
    expect(isFollowUpDue(undefined, today)).toBe(false);
  });
  it("daysBetween", () => {
    expect(daysBetween("2026-12-27", "2027-01-03")).toBe(7);
  });
});

describe("renewalMessage", () => {
  const v = {
    owner: "Asha",
    library: "Star Library",
    plan: "Basic",
    expiry: "2026-12-30",
    expiryLabel: "30 Dec 2026",
    link: "https://x/app/subscription",
  };
  it("says how many days are left", () => {
    expect(renewalMessage(v, "hinglish", today)).toContain("3 din me");
    expect(renewalMessage({ ...v, expiry: today }, "en", today)).toContain("ends today");
    expect(renewalMessage(v, "en", today)).toContain(v.link);
  });
  it("expired and first-payment texts", () => {
    expect(renewalMessage({ ...v, expiry: "2026-12-20" }, "en", today)).toContain("ended on");
    expect(renewalMessage({ ...v, expiry: null }, "hi", today)).toContain("पहला पेमेंट");
  });
  it("wa link adds 91", () => {
    expect(waTo("98765 43210", "hi")).toBe("https://wa.me/919876543210?text=hi");
  });
});

describe("conversionFunnel", () => {
  it("counts trials that later paid and recent sign-ups that paid", () => {
    const h = [
      {
        org_id: "a",
        type: "free_trial",
        mode: "free",
        amount: 0,
        created_at: "2026-12-01T00:00:00Z",
      },
      { org_id: "a", type: "paid", mode: "upi", amount: 499, created_at: "2026-12-10T00:00:00Z" },
      {
        org_id: "b",
        type: "paid_trial",
        mode: "cash",
        amount: 99,
        created_at: "2026-12-05T00:00:00Z",
      },
      { org_id: "c", type: "paid", mode: "upi", amount: 499, created_at: "2026-12-20T00:00:00Z" },
      {
        org_id: "gone",
        type: "free_trial",
        mode: "free",
        amount: 0,
        created_at: "2026-12-01T00:00:00Z",
      },
    ] as const;
    const orgs = [
      { id: "a", created_at: "2026-11-01T00:00:00Z" },
      { id: "b", created_at: "2026-12-05T00:00:00Z" },
      { id: "c", created_at: "2026-12-19T00:00:00Z" },
      { id: "d", created_at: "2026-12-25T00:00:00Z" },
    ];
    const f = conversionFunnel([...h], orgs, now);
    expect(f).toEqual({ trials: 2, trialsPaid: 1, signups: 3, signupsPaid: 2 });
  });
});

describe("csv", () => {
  it("quotes and guards formulas", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
    expect(toCsv(["x"], [[1]])).toBe("\uFEFFx\r\n1\r\n");
  });
});

import { detectFestival } from "@/lib/festival";
describe("detectFestival", () => {
  it("reads the offer name first", () => {
    expect(detectFestival("Diwali Dhamaka 20%")).toBe("diwali");
    expect(detectFestival("होली ऑफर")).toBe("holi");
    expect(detectFestival("Naya Saal offer")).toBe("newyear");
    expect(detectFestival("Eid special", "2026-12-27")).toBe("eid");
  });
  it("falls back to the start date", () => {
    expect(detectFestival("Big sale", "2026-12-29")).toBe("newyear");
    expect(detectFestival("Big sale", "2026-08-14")).toBe("independence");
    expect(detectFestival("Big sale", "2026-06-01")).toBeNull();
  });
});

import { expectedRenewals, monthRange } from "@/lib/library-insights";
describe("expected renewals", () => {
  it("month range in IST", () => {
    expect(monthRange("2026-12-27")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(monthRange("2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });
  it("uses last paid amount, else plan price", () => {
    const o = (id: string, exp: string, price: number) => ({
      id,
      name: id,
      owner_name: "x",
      phone: "9",
      plan_expiry: exp,
      plan: { name: "Basic", price },
    });
    const r = expectedRenewals(
      [o("b", "2026-12-30", 300), o("a", "2026-12-05", 500)],
      new Map([["a", 450]]),
    );
    expect(r.rows.map((x) => [x.id, x.amount, x.source])).toEqual([
      ["a", 450, "last"],
      ["b", 300, "plan"],
    ]);
    expect(r.total).toBe(750);
  });
});

import { buildMonthReport, lastMonth } from "@/lib/library-insights";
describe("monthly report", () => {
  it("previous month across a year end", () => {
    expect(lastMonth("2027-01-03")).toEqual({
      start: "2026-12-01",
      end: "2026-12-31",
      key: "2026-12",
    });
    expect(lastMonth("2026-03-15").end).toBe("2026-02-28");
  });
  it("sums money and profit", () => {
    const r = buildMonthReport({
      payments: [
        { amount: 500, mode: "upi" },
        { amount: 300, mode: "cash" },
        { amount: -100, mode: "cash" },
      ],
      expenses: [{ amount: 200 }],
      joined: 4,
      left: 1,
    });
    expect(r).toMatchObject({
      collected: 700,
      upi: 500,
      cash: 200,
      expenses: 200,
      profit: 500,
      entries: 3,
    });
  });
});

import {
  DEFAULT_EXPIRING_DAYS,
  EXPIRING_DAY_PRESETS,
  expiringUntil,
  parseExpiringDays,
} from "@/lib/library-insights";

describe("Step 4.1 renewal reminder days", () => {
  it("defaults to 7 when the setting is missing or odd", () => {
    expect(DEFAULT_EXPIRING_DAYS).toBe(7);
    for (const v of [null, undefined, "", "abc", "0", "-3", "2.5", "91", "1e2"])
      expect(parseExpiringDays(v)).toBe(7);
  });
  it("keeps any whole number from 1 to 90", () => {
    expect(parseExpiringDays("3")).toBe(3);
    expect(parseExpiringDays(" 15 ")).toBe(15);
    expect(parseExpiringDays("1")).toBe(1);
    expect(parseExpiringDays("90")).toBe(90);
    expect(parseExpiringDays(30)).toBe(30);
    expect(EXPIRING_DAY_PRESETS).toContain(3);
    expect(EXPIRING_DAY_PRESETS).toContain(7);
  });
  it("uses the chosen window for ending soon", () => {
    const today = "2026-12-27";
    expect(isExpiringSoon({ plan_expiry: "2026-12-30" }, today, 3)).toBe(true);
    expect(isExpiringSoon({ plan_expiry: "2026-12-31" }, today, 3)).toBe(false);
    expect(isExpiringSoon({ plan_expiry: "2027-01-10" }, today, 15)).toBe(true);
    expect(expiringUntil(today, 3)).toBe("2026-12-30");
  });
});
