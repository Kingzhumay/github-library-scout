import { describe, expect, it } from "vitest";
import {
  isMissingOffers,
  maxUsesTooLow,
  offerInput,
  offerStatus,
  sortOffers,
  type OfferRow,
} from "@/lib/offer-helpers";
import { offerApplies } from "@/lib/subscription-pricing";

const base: OfferRow = {
  id: "o1",
  name: "Diwali",
  kind: "percent",
  value: 10,
  plan_ids: [],
  start_date: "2026-12-20",
  end_date: "2026-12-31",
  max_uses: null,
  used_count: 0,
  active: true,
  created_at: "2026-12-19T10:00:00Z",
};
const PLAN = "11111111-1111-4111-8111-111111111111";

describe("offerStatus", () => {
  it("running inside the dates", () => {
    expect(offerStatus(base, "2026-12-20")).toBe("running");
    expect(offerStatus(base, "2026-12-31")).toBe("running");
  });
  it("scheduled before start, ended after end", () => {
    expect(offerStatus(base, "2026-12-19")).toBe("scheduled");
    expect(offerStatus(base, "2027-01-01")).toBe("ended");
  });
  it("used up when max uses reached", () => {
    expect(offerStatus({ ...base, max_uses: 5, used_count: 5 }, "2026-12-25")).toBe("usedUp");
    expect(offerStatus({ ...base, max_uses: 5, used_count: 4 }, "2026-12-25")).toBe("running");
  });
  it("off wins over everything", () => {
    expect(offerStatus({ ...base, active: false }, "2026-12-25")).toBe("off");
  });
  it("running matches what owners can use (any plan)", () => {
    for (const d of ["2026-12-19", "2026-12-25", "2027-01-01"]) {
      expect(offerStatus(base, d) === "running").toBe(offerApplies(base, PLAN, d));
    }
  });
});

describe("sortOffers", () => {
  it("running first, off last", () => {
    const rows = [
      { ...base, id: "off", active: false },
      { ...base, id: "ended", end_date: "2026-12-21" },
      { ...base, id: "run" },
      { ...base, id: "sched", start_date: "2026-12-28" },
    ];
    expect(sortOffers(rows, "2026-12-25").map((r) => r.id)).toEqual([
      "run",
      "sched",
      "ended",
      "off",
    ]);
  });
});

describe("offerInput", () => {
  const form = {
    name: "  New year ",
    kind: "flat",
    value: "100",
    plan_ids: [],
    start_date: "2026-12-25",
    end_date: "2027-01-05",
    max_uses: "",
    active: true,
  };
  it("parses a valid form", () => {
    const r = offerInput.parse(form);
    expect(r).toMatchObject({ name: "New year", value: 100, max_uses: null, plan_ids: [] });
  });
  it("max uses number", () => {
    expect(offerInput.parse({ ...form, max_uses: "20" }).max_uses).toBe(20);
    expect(offerInput.safeParse({ ...form, max_uses: "0" }).success).toBe(false);
    expect(offerInput.safeParse({ ...form, max_uses: "2.5" }).success).toBe(false);
  });
  it("rejects end before start", () => {
    expect(offerInput.safeParse({ ...form, end_date: "2026-12-24" }).success).toBe(false);
  });
  it("percent max 100, value > 0", () => {
    expect(offerInput.safeParse({ ...form, kind: "percent", value: "101" }).success).toBe(false);
    expect(offerInput.safeParse({ ...form, kind: "percent", value: "100" }).success).toBe(true);
    expect(offerInput.safeParse({ ...form, value: "0" }).success).toBe(false);
    expect(offerInput.safeParse({ ...form, name: "   " }).success).toBe(false);
  });
  it("rounds value to 2 decimals", () => {
    expect(offerInput.parse({ ...form, value: "12.345" }).value).toBe(12.35);
  });
});

describe("misc", () => {
  it("detects the missing offers table", () => {
    expect(isMissingOffers({ code: "PGRST205", message: "" })).toBe(true);
    expect(isMissingOffers({ code: "42P01", message: "" })).toBe(true);
    expect(isMissingOffers({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingOffers(null)).toBe(false);
  });
  it("max uses below used count", () => {
    expect(maxUsesTooLow(3, 4)).toBe(true);
    expect(maxUsesTooLow(4, 4)).toBe(false);
    expect(maxUsesTooLow(null, 9)).toBe(false);
  });
});
