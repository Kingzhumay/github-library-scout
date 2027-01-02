/**
 * Estimate System Calculator (Super Admin → Settings): pure, browser-only maths that
 * projects free-plan usage for a given number of libraries, students and staff.
 * Limits come from the live meters (usage-meters.ts / UsageCard) so they never drift.
 */
import {
  CLOUDFLARE_FREE,
  FREE_DB_BYTES,
  GB,
  SUPABASE_FREE,
  type ResetKind,
} from "@/lib/usage-meters";

const MIB = 1024 * 1024;

export const FREE_PLAN_LIMITS = {
  databaseMB: FREE_DB_BYTES / MIB,
  bandwidthGB: (SUPABASE_FREE["sb_egress_uncached"] ?? 5 * GB) / GB,
  monthlyActiveUsers: SUPABASE_FREE["sb_mau"] ?? 50_000,
  workerRequestsPerDay: CLOUDFLARE_FREE.requestsPerDay,
  r2StorageGB: CLOUDFLARE_FREE.r2StorageBytes / GB,
  r2UploadsPerMonth: CLOUDFLARE_FREE.r2ClassAPerMonth,
  r2ViewsPerMonth: CLOUDFLARE_FREE.r2ClassBPerMonth,
} as const;

export const ACTIVITY_REQUESTS = {
  normal: 60,
  medium: 150,
  peak: 300,
} as const;

export type ActivityLevel = keyof typeof ACTIVITY_REQUESTS;
export type MeterId =
  | "database"
  | "bandwidth"
  | "monthlyUsers"
  | "workerRequests"
  | "r2Storage"
  | "r2Uploads"
  | "r2Views";
export type MeterGroup = "supabase" | "cloudflare";
export type MeterUnit = "mb" | "users" | "gb" | "requests" | "uploads" | "views";
export type MeterStatus = "green" | "amber" | "red" | "over";

export interface EstimateAssumptions {
  dbPerStudentKB: number;
  dbPerStudentMonthKB: number;
  dbPerLibraryKB: number;
  dbBaseMB: number;
  photoKB: number;
  responseKB: number;
  photoViewsPerActiveUserPerDay: number;
  /** 9.1b public seat map: opens per student per day (entrance QR page + Seat tab). */
  seatMapViewsPerStudentPerDay: number;
  /** 9.1b: Supabase reads per library per day (cache miss ≤ 1 / min while busy). */
  seatMapMissesPerLibraryPerDay: number;
  /** 9.1b: KB sent by Supabase per seat map read (~100 seats). */
  seatMapKB: number;
}

export interface EstimateInputs {
  libraries: number;
  studentsPerLibrary: number;
  owners: number;
  staffPerLibrary: number;
  activeShare: number;
  activity: ActivityLevel;
  months: number;
  photoShare: number;
  growth: number;
  assumptions: EstimateAssumptions;
}

/** Live numbers the Settings page already has (no extra fetch). */
export interface CurrentUsageSnapshot {
  libraries: number;
  students: number;
  databaseMB: number;
  r2StorageGB: number;
}

export interface EstimateMeter {
  id: MeterId;
  group: MeterGroup;
  value: number;
  limit: number;
  percentage: number;
  unit: MeterUnit;
  reset: ResetKind;
}

export interface EstimateResult {
  totalStudents: number;
  totalLogins: number;
  activeUsersPerDay: number;
  meters: EstimateMeter[];
}

export const DEFAULT_ASSUMPTIONS: EstimateAssumptions = {
  dbPerStudentKB: 2,
  dbPerStudentMonthKB: 3,
  dbPerLibraryKB: 150,
  dbBaseMB: 0,
  photoKB: 150,
  responseKB: 5,
  photoViewsPerActiveUserPerDay: 40,
  seatMapViewsPerStudentPerDay: 2,
  seatMapMissesPerLibraryPerDay: 60,
  seatMapKB: 6,
};

export const INPUT_RANGES = {
  libraries: [1, 5_000],
  studentsPerLibrary: [10, 1_000],
  owners: [1, 5_000],
  staffPerLibrary: [0, 10],
  activeShare: [10, 100],
  months: [1, 60],
  photoShare: [0, 100],
  growth: [0, 50],
} as const;

const DEFAULT_PHOTO_SHARE = 70;
const DEFAULT_MONTHS = 12;

function finiteOr(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function normalizeActivity(value: unknown, fallback: ActivityLevel): ActivityLevel {
  return value === "normal" || value === "medium" || value === "peak" ? value : fallback;
}

export function normalizeInputs(raw: unknown, fallback: EstimateInputs): EstimateInputs {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawAssumptions =
    source["assumptions"] && typeof source["assumptions"] === "object"
      ? (source["assumptions"] as Record<string, unknown>)
      : {};
  const range = (key: keyof typeof INPUT_RANGES): number => {
    const [min, max] = INPUT_RANGES[key];
    return Math.round(clamp(finiteOr(source[key], fallback[key]), min, max));
  };
  const assumption = (key: keyof EstimateAssumptions, max = 1_000_000): number =>
    clamp(finiteOr(rawAssumptions[key], fallback.assumptions[key]), 0, max);

  return {
    libraries: range("libraries"),
    studentsPerLibrary: range("studentsPerLibrary"),
    owners: range("owners"),
    staffPerLibrary: range("staffPerLibrary"),
    activeShare: range("activeShare"),
    activity: normalizeActivity(source["activity"], fallback.activity),
    months: range("months"),
    photoShare: range("photoShare"),
    growth: range("growth"),
    assumptions: {
      dbPerStudentKB: assumption("dbPerStudentKB"),
      dbPerStudentMonthKB: assumption("dbPerStudentMonthKB"),
      dbPerLibraryKB: assumption("dbPerLibraryKB"),
      dbBaseMB: assumption("dbBaseMB", 1_000_000_000),
      photoKB: assumption("photoKB"),
      responseKB: assumption("responseKB"),
      photoViewsPerActiveUserPerDay: assumption("photoViewsPerActiveUserPerDay"),
      seatMapViewsPerStudentPerDay: assumption("seatMapViewsPerStudentPerDay"),
      seatMapMissesPerLibraryPerDay: assumption("seatMapMissesPerLibraryPerDay"),
      seatMapKB: assumption("seatMapKB"),
    },
  };
}

/** Database MB the formula gives for these libraries / students / months (without the base). */
function formulaDatabaseMB(
  libraries: number,
  students: number,
  months: number,
  a: EstimateAssumptions,
): number {
  return (
    (libraries * a.dbPerLibraryKB) / 1024 +
    (students * (a.dbPerStudentKB + a.dbPerStudentMonthKB * months)) / 1024
  );
}

/**
 * Starting inputs. With live numbers: libraries / students from today, database base
 * calibrated (live size minus the formula's value, never below 0) and photo size from
 * live R2 ÷ (students × photo share), 150 KB when there is no R2 data.
 */
export function createDefaultInputs(snapshot?: CurrentUsageSnapshot): EstimateInputs {
  const libraries = Math.round(clamp(finiteOr(snapshot?.libraries, 1), ...INPUT_RANGES.libraries));
  const students = Math.max(0, finiteOr(snapshot?.students, libraries * 10));
  const studentsPerLibrary = Math.round(
    clamp(libraries > 0 ? students / libraries : 10, ...INPUT_RANGES.studentsPerLibrary),
  );
  const r2GB = Math.max(0, finiteOr(snapshot?.r2StorageGB, 0));
  const photoStudents = students * (DEFAULT_PHOTO_SHARE / 100);
  const assumptions: EstimateAssumptions = {
    ...DEFAULT_ASSUMPTIONS,
    dbBaseMB: Math.max(
      0,
      finiteOr(snapshot?.databaseMB, 0) -
        formulaDatabaseMB(libraries, students, DEFAULT_MONTHS, DEFAULT_ASSUMPTIONS),
    ),
    photoKB:
      photoStudents > 0 && r2GB > 0 ? (r2GB * MIB) / photoStudents : DEFAULT_ASSUMPTIONS.photoKB,
  };

  return {
    libraries,
    studentsPerLibrary,
    owners: libraries,
    staffPerLibrary: 1,
    activeShare: 60,
    activity: "normal",
    months: DEFAULT_MONTHS,
    photoShare: DEFAULT_PHOTO_SHARE,
    growth: 5,
    assumptions,
  };
}

export function getTotalStudents(inputs: EstimateInputs): number {
  return Math.max(0, inputs.libraries * inputs.studentsPerLibrary);
}

export function calculateEstimate(
  inputs: EstimateInputs,
  activity: ActivityLevel = inputs.activity,
): EstimateResult {
  const totalStudents = getTotalStudents(inputs);
  const totalLogins = Math.max(0, inputs.owners + inputs.libraries * inputs.staffPerLibrary);
  const activeUsersPerDay = Math.max(0, totalLogins * (inputs.activeShare / 100));
  const requestsPerUser = ACTIVITY_REQUESTS[activity];
  const a = inputs.assumptions;
  const databaseMB =
    a.dbBaseMB + formulaDatabaseMB(inputs.libraries, totalStudents, inputs.months, a);
  // 9.1b public seat map: every open = 1 Worker request; only cache misses reach Supabase.
  const seatMapGB = (inputs.libraries * a.seatMapMissesPerLibraryPerDay * a.seatMapKB * 30) / MIB;
  const bandwidthGB = (activeUsersPerDay * requestsPerUser * a.responseKB * 30) / MIB + seatMapGB;
  const workerRequestsPerDay =
    activeUsersPerDay * requestsPerUser + totalStudents * a.seatMapViewsPerStudentPerDay;
  const r2StorageGB = (totalStudents * (inputs.photoShare / 100) * a.photoKB) / MIB;
  const r2UploadsPerMonth = totalStudents * (inputs.growth / 100) * (inputs.photoShare / 100) * 2;
  const r2ViewsPerMonth = activeUsersPerDay * a.photoViewsPerActiveUserPerDay * 30;
  const L = FREE_PLAN_LIMITS;
  // Same order as the live meters: Supabase (DB, egress, MAU), then Cloudflare.
  const values: Omit<EstimateMeter, "percentage">[] = [
    {
      id: "database",
      group: "supabase",
      value: databaseMB,
      limit: L.databaseMB,
      unit: "mb",
      reset: "never",
    },
    {
      id: "bandwidth",
      group: "supabase",
      value: bandwidthGB,
      limit: L.bandwidthGB,
      unit: "gb",
      reset: "cycle",
    },
    {
      id: "monthlyUsers",
      group: "supabase",
      value: totalLogins,
      limit: L.monthlyActiveUsers,
      unit: "users",
      reset: "cycle",
    },
    {
      id: "workerRequests",
      group: "cloudflare",
      value: workerRequestsPerDay,
      limit: L.workerRequestsPerDay,
      unit: "requests",
      reset: "daily_utc",
    },
    {
      id: "r2Storage",
      group: "cloudflare",
      value: r2StorageGB,
      limit: L.r2StorageGB,
      unit: "gb",
      reset: "never",
    },
    {
      id: "r2Uploads",
      group: "cloudflare",
      value: r2UploadsPerMonth,
      limit: L.r2UploadsPerMonth,
      unit: "uploads",
      reset: "monthly_utc",
    },
    {
      id: "r2Views",
      group: "cloudflare",
      value: r2ViewsPerMonth,
      limit: L.r2ViewsPerMonth,
      unit: "views",
      reset: "monthly_utc",
    },
  ];
  const meters = values.map((m) => {
    const value = Number.isFinite(m.value) ? Math.max(0, m.value) : 0;
    return { ...m, value, percentage: m.limit > 0 ? (value / m.limit) * 100 : 0 };
  });

  return { totalStudents, totalLogins, activeUsersPerDay, meters };
}

/** Green under 70%, amber 70–90%, red above 90%, "over" above 100%. */
export function getMeterStatus(percentage: number): MeterStatus {
  if (!Number.isFinite(percentage)) return "green";
  if (percentage > 100) return "over";
  if (percentage > 90) return "red";
  if (percentage >= 70) return "amber";
  return "green";
}

export function findFirstLimit(meters: EstimateMeter[]): EstimateMeter {
  return meters.reduce((highest, current) =>
    current.percentage > highest.percentage ? current : highest,
  );
}

/** Same network at a different size: owners keep their per-library ratio. */
export function scaleToLibraries(inputs: EstimateInputs, libraries: number): EstimateInputs {
  const ownersPerLibrary = inputs.libraries > 0 ? inputs.owners / inputs.libraries : 1;
  return { ...inputs, libraries, owners: Math.max(1, Math.round(libraries * ownersPerLibrary)) };
}

export const MAX_LIBRARIES = INPUT_RANGES.libraries[1];

/** Most libraries (same students / staff per library) that fit every free limit. */
export function calculateMaximumCapacity(inputs: EstimateInputs): {
  libraries: number;
  students: number;
} {
  const fits = (libraries: number): boolean =>
    calculateEstimate(scaleToLibraries(inputs, libraries)).meters.every((m) => m.percentage <= 100);

  if (!fits(1)) return { libraries: 0, students: 0 };
  let low = 1;
  let high = MAX_LIBRARIES;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (fits(middle)) low = middle;
    else high = middle - 1;
  }
  return { libraries: low, students: low * inputs.studentsPerLibrary };
}

/**
 * Months until a meter reaches 100% as students grow by `growth`% a month and history
 * keeps adding up. 0 = already over, null = not within 5 years.
 */
export function calculateMonthsUntilFull(inputs: EstimateInputs): number | null {
  if (calculateEstimate(inputs).meters.some((m) => m.percentage >= 100)) return 0;
  const currentStudents = getTotalStudents(inputs);
  for (let month = 1; month <= 60; month += 1) {
    const projected: EstimateInputs = {
      ...inputs,
      studentsPerLibrary:
        (currentStudents * (1 + inputs.growth / 100) ** month) / Math.max(1, inputs.libraries),
      months: inputs.months + month,
    };
    if (calculateEstimate(projected).meters.some((m) => m.percentage >= 100)) return month;
  }
  return null;
}

export type PaidPlan = "supabasePro" | "workersPaid" | "r2PayAsYouGo";

/** Paid plan that removes the limit of one meter. */
export function getPaidPlanForMeter(id: MeterId): PaidPlan {
  if (id === "database" || id === "bandwidth" || id === "monthlyUsers") return "supabasePro";
  if (id === "workerRequests") return "workersPaid";
  return "r2PayAsYouGo";
}

/** Paid plan names for every meter that is over its free limit. */
export function getPaidPlans(meters: EstimateMeter[]): PaidPlan[] {
  const plans = new Set<PaidPlan>();
  for (const m of meters) {
    if (m.percentage <= 100) continue;
    plans.add(getPaidPlanForMeter(m.id));
  }
  return [...plans];
}

/**
 * Step 1.4: official monthly base price (USD) of each paid plan, from the official pricing pages.
 * Editable constants: when a price changes, update the number AND `PAID_PLAN_PRICE_CHECKED_ON`.
 * Extra usage above each plan's included amount is billed on top (not shown here).
 */
export const PAID_PLAN_PRICE_CHECKED_ON = "2026-12-29";

export interface PaidPlanPrice {
  usdPerMonth: number;
  /** true = no fixed monthly fee, pay only for usage above the free amount. */
  usageOnly: boolean;
  source: string;
}

export const PAID_PLAN_PRICES: Record<PaidPlan, PaidPlanPrice> = {
  supabasePro: { usdPerMonth: 25, usageOnly: false, source: "https://supabase.com/pricing" },
  workersPaid: {
    usdPerMonth: 5,
    usageOnly: false,
    source: "https://developers.cloudflare.com/workers/platform/pricing/",
  },
  r2PayAsYouGo: {
    usdPerMonth: 0,
    usageOnly: true,
    source: "https://developers.cloudflare.com/r2/pricing/",
  },
};

/** What the owner pays for servers today (all free plans). */
export const CURRENT_MONTHLY_COST_INR = 0;

export function getPaidPlanPrice(plan: PaidPlan): PaidPlanPrice {
  return PAID_PLAN_PRICES[plan];
}

/** Step 1.1: compact list of the inputs behind "Maximum capacity" / "Time until full". */
export interface AssumptionItem {
  key:
    | "averageStudents"
    | "activeShare"
    | "activityLevel"
    | "monthsHistory"
    | "photoShare"
    | "growth"
    | "responseSize"
    | "dbPerStudentMonth";
  value: number | ActivityLevel;
  unit: "" | "%" | "months" | "kb" | "activity";
}

export function getAssumptionsSummary(inputs: EstimateInputs): AssumptionItem[] {
  return [
    { key: "averageStudents", value: inputs.studentsPerLibrary, unit: "" },
    { key: "activeShare", value: inputs.activeShare, unit: "%" },
    { key: "activityLevel", value: inputs.activity, unit: "activity" },
    { key: "monthsHistory", value: inputs.months, unit: "months" },
    { key: "photoShare", value: inputs.photoShare, unit: "%" },
    { key: "growth", value: inputs.growth, unit: "%" },
    { key: "responseSize", value: inputs.assumptions.responseKB, unit: "kb" },
    { key: "dbPerStudentMonth", value: inputs.assumptions.dbPerStudentMonthKB, unit: "kb" },
  ];
}

/** Step 1.2: min–max per mode. "Min" uses a higher daily active %, "max" a lower one. */
export const ACTIVE_SHARE_SPREAD = 15;

export interface ActiveShareRange {
  low: number;
  high: number;
}

/** Lower / higher daily active % around the current input, kept inside the slider range. */
export function getActiveShareRange(activeShare: number): ActiveShareRange {
  const [min, max] = INPUT_RANGES.activeShare;
  const current = clamp(activeShare, min, max);
  return {
    low: Math.round(clamp(current - ACTIVE_SHARE_SPREAD, min, max)),
    high: Math.round(clamp(current + ACTIVE_SHARE_SPREAD, min, max)),
  };
}

export interface MinMax {
  min: number;
  max: number;
}

export interface ModeRange {
  activity: ActivityLevel;
  /** Libraries / students that fit every free limit (min = at the higher active %). */
  libraries: MinMax;
  students: MinMax;
  /** Usage at today's inputs (min = at the lower active %). */
  egressGBPerMonth: MinMax;
  databaseMB: MinMax;
  workerRequestsPerDay: MinMax;
  /** Meter that fills first in the busier case (higher active %). */
  firstLimit: MeterId;
  /** Step 1.4: paid plan needed when that first limit is crossed. */
  paidPlan: PaidPlan;
}

const ACTIVITY_ORDER: ActivityLevel[] = ["normal", "medium", "peak"];

function meterValue(result: EstimateResult, id: MeterId): number {
  return result.meters.find((m) => m.id === id)?.value ?? 0;
}

function minMax(a: number, b: number): MinMax {
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** One row per mode (Light = normal, Medium, Peak). Pure: no network, no storage. */
export function calculateModeRanges(inputs: EstimateInputs): ModeRange[] {
  const range = getActiveShareRange(inputs.activeShare);
  return ACTIVITY_ORDER.map((activity) => {
    const quiet: EstimateInputs = { ...inputs, activity, activeShare: range.low };
    const busy: EstimateInputs = { ...inputs, activity, activeShare: range.high };
    const quietCap = calculateMaximumCapacity(quiet);
    const busyCap = calculateMaximumCapacity(busy);
    const quietResult = calculateEstimate(quiet);
    const busyResult = calculateEstimate(busy);
    return {
      activity,
      libraries: minMax(busyCap.libraries, quietCap.libraries),
      students: minMax(busyCap.students, quietCap.students),
      egressGBPerMonth: minMax(
        meterValue(quietResult, "bandwidth"),
        meterValue(busyResult, "bandwidth"),
      ),
      databaseMB: minMax(meterValue(quietResult, "database"), meterValue(busyResult, "database")),
      workerRequestsPerDay: minMax(
        meterValue(quietResult, "workerRequests"),
        meterValue(busyResult, "workerRequests"),
      ),
      firstLimit: findFirstLimit(busyResult.meters).id,
      paidPlan: getPaidPlanForMeter(findFirstLimit(busyResult.meters).id),
    };
  });
}
