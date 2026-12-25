import { describe, expect, it } from "vitest";
import { historyPeriod, normalizePayment } from "@/lib/income-helpers";

describe("historyPeriod", () => {
  it("new library starts today", () => {
    expect(historyPeriod(null, "2027-01-30", "2027-01-01")).toEqual({
      start: "2027-01-01",
      end: "2027-01-30",
      days: 30,
    });
  });
  it("extension starts after running expiry", () => {
    expect(historyPeriod("2027-01-10", "2027-02-09", "2027-01-01")).toEqual({
      start: "2027-01-11",
      end: "2027-02-09",
      days: 30,
    });
  });
  it("expired plan restarts today", () => {
    expect(historyPeriod("2026-12-01", "2027-01-05", "2027-01-01")?.start).toBe("2027-01-01");
  });
  it("shortening adds no history", () => {
    expect(historyPeriod("2027-02-01", "2027-01-20", "2027-01-01")).toBeNull();
  });
});

describe("normalizePayment", () => {
  it("free trial is always free ₹0", () => {
    expect(normalizePayment({ type: "free_trial", mode: "upi", amount: "500" })).toEqual({
      type: "free_trial",
      mode: "free",
      amount: 0,
    });
  });
  it("paid needs an amount", () => {
    expect(normalizePayment({ type: "paid", mode: "cash", amount: "" })).toBeNull();
    expect(normalizePayment({ type: "paid", mode: "cash", amount: "299" })?.amount).toBe(299);
  });
});
