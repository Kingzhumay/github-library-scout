import { describe, expect, it } from "vitest";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";
import { CLOUDFLARE_FREE, FREE_DB_BYTES, GB, SUPABASE_FREE } from "@/lib/usage-meters";
import {
  FREE_PLAN_LIMITS,
  calculateEstimate,
  calculateMaximumCapacity,
  calculateMonthsUntilFull,
  createDefaultInputs,
  findFirstLimit,
  getMeterStatus,
  getPaidPlans,
  normalizeInputs,
  scaleToLibraries,
  type EstimateInputs,
} from "@/lib/estimate-calculator";

const baseInputs = (): EstimateInputs => createDefaultInputs();

describe("estimate calculator", () => {
  it("uses the same free limits as the live meters", () => {
    expect(FREE_PLAN_LIMITS.databaseMB).toBe(FREE_DB_BYTES / 1024 / 1024);
    expect(FREE_PLAN_LIMITS.bandwidthGB * GB).toBe(SUPABASE_FREE["sb_egress_uncached"]);
    expect(FREE_PLAN_LIMITS.monthlyActiveUsers).toBe(SUPABASE_FREE["sb_mau"]);
    expect(FREE_PLAN_LIMITS.workerRequestsPerDay).toBe(CLOUDFLARE_FREE.requestsPerDay);
    expect(FREE_PLAN_LIMITS.r2StorageGB * GB).toBe(CLOUDFLARE_FREE.r2StorageBytes);
    expect(FREE_PLAN_LIMITS.r2UploadsPerMonth).toBe(CLOUDFLARE_FREE.r2ClassAPerMonth);
    expect(FREE_PLAN_LIMITS.r2ViewsPerMonth).toBe(CLOUDFLARE_FREE.r2ClassBPerMonth);
  });

  it("keeps the live meter order: Supabase first, then Cloudflare", () => {
    const ids = calculateEstimate(baseInputs()).meters.map((m) => m.id);
    expect(ids).toEqual([
      "database",
      "bandwidth",
      "monthlyUsers",
      "workerRequests",
      "r2Storage",
      "r2Uploads",
      "r2Views",
    ]);
  });

  it("keeps minimum and invalid inputs finite and non-negative", () => {
    const inputs = normalizeInputs(
      {
        libraries: 0,
        studentsPerLibrary: 0,
        owners: Number.NaN,
        staffPerLibrary: 0,
        activeShare: 0,
        months: 0,
        photoShare: 0,
        growth: 0,
        assumptions: { dbPerStudentKB: -10, photoKB: Number.NaN },
      },
      baseInputs(),
    );
    const result = calculateEstimate(inputs);
    expect(result.totalStudents).toBeGreaterThanOrEqual(0);
    expect(result.meters.every((m) => Number.isFinite(m.value) && m.value >= 0)).toBe(true);
    expect(result.meters.every((m) => Number.isFinite(m.percentage) && m.percentage >= 0)).toBe(
      true,
    );
  });

  it("estimates 30,000 daily worker requests for 100 active users at Peak", () => {
    const inputs = {
      ...baseInputs(),
      libraries: 1,
      owners: 100,
      staffPerLibrary: 0,
      activeShare: 100,
      activity: "peak" as const,
      // 9.1b: public seat map opens are counted separately (students, not logins).
      assumptions: { ...baseInputs().assumptions, seatMapViewsPerStudentPerDay: 0 },
    };
    const requests = calculateEstimate(inputs).meters.find((m) => m.id === "workerRequests");
    expect(requests?.value).toBe(30_000);
    expect(requests?.percentage).toBe(30);
  });

  it("doubles students and worker requests when libraries and owners double", () => {
    const small = {
      ...baseInputs(),
      libraries: 10,
      owners: 10,
      activeShare: 100,
      activity: "peak" as const,
    };
    const large = { ...small, libraries: 20, owners: 20 };
    const s = calculateEstimate(small);
    const l = calculateEstimate(large);
    const req = (r: typeof s) => r.meters.find((m) => m.id === "workerRequests")?.value ?? 0;
    expect(l.totalStudents).toBe(s.totalStudents * 2);
    expect(req(l)).toBe(req(s) * 2);
  });

  it("uses the green, amber, red and over-limit thresholds", () => {
    expect(getMeterStatus(69)).toBe("green");
    expect(getMeterStatus(70)).toBe("amber");
    expect(getMeterStatus(90)).toBe("amber");
    expect(getMeterStatus(91)).toBe("red");
    expect(getMeterStatus(100)).toBe("red");
    expect(getMeterStatus(120)).toBe("over");
  });

  it("finds the maximum capacity where every meter fits and one more library crosses a limit", () => {
    const inputs: EstimateInputs = {
      ...baseInputs(),
      libraries: 50,
      studentsPerLibrary: 100,
      owners: 50,
      staffPerLibrary: 10,
      activeShare: 100,
      activity: "peak",
      photoShare: 100,
      growth: 50,
      assumptions: { ...baseInputs().assumptions, photoKB: 1_000 },
    };
    const capacity = calculateMaximumCapacity(inputs);
    const at = calculateEstimate(scaleToLibraries(inputs, capacity.libraries));
    const oneMore = calculateEstimate(scaleToLibraries(inputs, capacity.libraries + 1));
    expect(capacity.libraries).toBeGreaterThan(0);
    expect(capacity.students).toBe(capacity.libraries * inputs.studentsPerLibrary);
    expect(at.meters.every((m) => m.percentage <= 100)).toBe(true);
    expect(oneMore.meters.some((m) => m.percentage > 100)).toBe(true);
  });

  it("returns the meter with the highest percentage as the first limit", () => {
    const result = calculateEstimate({
      ...baseInputs(),
      libraries: 500,
      owners: 5_000,
      activity: "peak",
    });
    expect(findFirstLimit(result.meters).percentage).toBe(
      Math.max(...result.meters.map((m) => m.percentage)),
    );
  });

  it("calibrates database base and photo size from live numbers", () => {
    const live = createDefaultInputs({
      libraries: 10,
      students: 600,
      databaseMB: 40,
      r2StorageGB: 0.05,
    });
    expect(live.libraries).toBe(10);
    expect(live.studentsPerLibrary).toBe(60);
    // Today's inputs reproduce today's database size.
    const db = calculateEstimate(live).meters.find((m) => m.id === "database");
    expect(db?.value).toBeCloseTo(40, 5);
    // 0.05 GB over 600 × 70% students.
    expect(live.assumptions.photoKB).toBeCloseTo((0.05 * 1024 * 1024) / 420, 5);

    const tiny = createDefaultInputs({
      libraries: 10,
      students: 600,
      databaseMB: 1,
      r2StorageGB: 0,
    });
    expect(tiny.assumptions.dbBaseMB).toBe(0);
    expect(tiny.assumptions.photoKB).toBe(150);
  });

  it("counts months until full and says 0 when already over", () => {
    const over = { ...baseInputs(), libraries: 5_000, owners: 5_000, activity: "peak" as const };
    expect(calculateMonthsUntilFull(over)).toBe(0);
    const tiny = { ...baseInputs(), growth: 0, months: 1 };
    expect(calculateMonthsUntilFull(tiny)).toBeNull();
    const growing = {
      ...baseInputs(),
      libraries: 100,
      owners: 100,
      studentsPerLibrary: 50,
      growth: 20,
    };
    const m = calculateMonthsUntilFull(growing);
    expect(m).not.toBeNull();
    expect(m!).toBeGreaterThan(0);
  });

  it("names paid plans only for meters over the free limit", () => {
    expect(getPaidPlans(calculateEstimate(baseInputs()).meters)).toEqual([]);
    const big = {
      ...baseInputs(),
      libraries: 5_000,
      owners: 5_000,
      staffPerLibrary: 10,
      activity: "peak" as const,
    };
    expect(getPaidPlans(calculateEstimate(big).meters)).toContain("workersPaid");
  });

  it("has every calculator text in English, Hindi and Hinglish", () => {
    const keys = Object.keys(en.estimateCalc).sort();
    expect(keys.length).toBeGreaterThan(80);
    expect(Object.keys(hi.estimateCalc).sort()).toEqual(keys);
    expect(Object.keys(hinglish.estimateCalc).sort()).toEqual(keys);
    for (const dict of [en.estimateCalc, hi.estimateCalc, hinglish.estimateCalc]) {
      for (const v of Object.values(dict)) expect(String(v).trim()).not.toBe("");
    }
  });
});
