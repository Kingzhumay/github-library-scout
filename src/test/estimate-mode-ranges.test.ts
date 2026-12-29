import { describe, expect, it } from "vitest";
import {
  ACTIVE_SHARE_SPREAD,
  calculateEstimate,
  calculateMaximumCapacity,
  calculateModeRanges,
  createDefaultInputs,
  getActiveShareRange,
} from "@/lib/estimate-calculator";

describe("getActiveShareRange", () => {
  it("spreads around the current active %", () => {
    expect(getActiveShareRange(60)).toEqual({
      low: 60 - ACTIVE_SHARE_SPREAD,
      high: 60 + ACTIVE_SHARE_SPREAD,
    });
  });

  it("stays inside 10–100", () => {
    expect(getActiveShareRange(10)).toEqual({ low: 10, high: 10 + ACTIVE_SHARE_SPREAD });
    expect(getActiveShareRange(100)).toEqual({ low: 100 - ACTIVE_SHARE_SPREAD, high: 100 });
    expect(getActiveShareRange(Number.NaN).low).toBe(10);
  });
});

describe("calculateModeRanges", () => {
  const inputs = {
    ...createDefaultInputs({ libraries: 75, students: 6375, databaseMB: 0, r2StorageGB: 0 }),
  };

  it("returns Light / Medium / Peak in order", () => {
    expect(calculateModeRanges(inputs).map((r) => r.activity)).toEqual([
      "normal",
      "medium",
      "peak",
    ]);
  });

  it("min never exceeds max", () => {
    for (const r of calculateModeRanges(inputs)) {
      for (const v of [
        r.libraries,
        r.students,
        r.egressGBPerMonth,
        r.databaseMB,
        r.workerRequestsPerDay,
      ]) {
        expect(v.min).toBeLessThanOrEqual(v.max);
      }
    }
  });

  it("busier modes fit fewer libraries and use more egress", () => {
    const [light, medium, peak] = calculateModeRanges(inputs);
    expect(peak!.libraries.max).toBeLessThanOrEqual(medium!.libraries.max);
    expect(medium!.libraries.max).toBeLessThanOrEqual(light!.libraries.max);
    expect(peak!.egressGBPerMonth.max).toBeGreaterThan(light!.egressGBPerMonth.max);
  });

  it("matches the single estimate at the low / high active %", () => {
    const { low, high } = getActiveShareRange(inputs.activeShare);
    const light = calculateModeRanges(inputs)[0]!;
    const quiet = { ...inputs, activity: "normal" as const, activeShare: low };
    const busy = { ...inputs, activity: "normal" as const, activeShare: high };
    expect(light.libraries.max).toBe(calculateMaximumCapacity(quiet).libraries);
    expect(light.libraries.min).toBe(calculateMaximumCapacity(busy).libraries);
    const worker = (i: typeof quiet) =>
      calculateEstimate(i).meters.find((m) => m.id === "workerRequests")!.value;
    expect(light.workerRequestsPerDay).toEqual({ min: worker(quiet), max: worker(busy) });
  });

  it("names a real meter as the first limit and never shows Supabase requests", () => {
    for (const r of calculateModeRanges(inputs)) {
      expect([
        "database",
        "bandwidth",
        "monthlyUsers",
        "workerRequests",
        "r2Storage",
        "r2Uploads",
        "r2Views",
      ]).toContain(r.firstLimit);
      expect(Object.keys(r)).not.toContain("supabaseRequests");
    }
  });
});
