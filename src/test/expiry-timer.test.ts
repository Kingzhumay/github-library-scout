import { describe, expect, it } from "vitest";
import { expiryEndMs, expiryLeft, planActive } from "@/lib/expiry-timer";

// 10:00 IST on 1 Jan 2027 = 04:30 UTC
const at = (iso: string) => new Date(iso).getTime();
const now = at("2027-01-01T04:30:00Z");

describe("expiry timer (IST)", () => {
  it("plan ends at IST midnight after the expiry day", () => {
    expect(new Date(expiryEndMs("2027-01-01")).toISOString()).toBe("2027-01-01T18:30:00.000Z");
  });
  it("shows whole days when a day or more is left", () => {
    expect(expiryLeft("2027-01-13", now)).toEqual({ unit: "days", count: 12, tone: "ok" });
  });
  it("is amber within 7 days", () => {
    expect(expiryLeft("2027-01-08", now).tone).toBe("soon");
    expect(expiryLeft("2027-01-09", now).tone).toBe("ok");
  });
  it("shows hours on the last day", () => {
    expect(expiryLeft("2027-01-01", now)).toEqual({ unit: "hours", count: 14, tone: "soon" });
    expect(expiryLeft("2027-01-01", at("2027-01-01T15:00:00Z"))).toEqual({
      unit: "hours",
      count: 3,
      tone: "soon",
    });
  });
  it("shows minutes in the last hour", () => {
    expect(expiryLeft("2027-01-01", at("2027-01-01T18:10:00Z"))).toEqual({
      unit: "minutes",
      count: 20,
      tone: "soon",
    });
  });
  it("is red once the day is over or no expiry is set", () => {
    expect(expiryLeft("2027-01-01", at("2027-01-01T18:30:00Z")).unit).toBe("expired");
    expect(expiryLeft("2026-12-31", now).tone).toBe("expired");
    expect(expiryLeft(null, now).unit).toBe("expired");
  });
  it("planActive matches org_writable's date rule", () => {
    expect(planActive("2027-01-01", "2027-01-01")).toBe(true);
    expect(planActive("2026-12-31", "2027-01-01")).toBe(false);
    expect(planActive(null, "2027-01-01")).toBe(false);
  });
});
