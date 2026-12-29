/**
 * Free-plan usage meters for the Super Admin (Supabase + Cloudflare).
 * Pure helpers (limits, reset times, parsing) so they can be tested; the network
 * calls live in usage-meters.functions.ts (server only).
 */

export const GB = 1_000_000_000;
export const WARN_PCT = 70;
/** Supabase Free database size limit (500 MB). */
export const FREE_DB_BYTES = 500 * 1024 * 1024;

/** How a meter's counter goes back to zero. */
export type ResetKind =
  /** Total size: never resets, only goes down when data is deleted. */
  | "never"
  /** Cloudflare daily counters: 00:00 UTC (05:30 IST). */
  | "daily_utc"
  /** Cloudflare monthly counters: 1st of the month, 00:00 UTC. */
  | "monthly_utc"
  /** Supabase organisation billing cycle end. */
  | "cycle";

export type MeterUnit = "bytes" | "count";

export type Meter = {
  id: MeterId;
  used: number;
  limit: number;
  unit: MeterUnit;
  reset: ResetKind;
  /** ISO time of the next reset (null for "never"). */
  resetAt: string | null;
};

export type MeterId =
  | "sb_egress_uncached"
  | "sb_egress_cached"
  | "sb_storage"
  | "sb_mau"
  | "sb_functions"
  | "sb_realtime_messages"
  | "sb_realtime_peak"
  | "cf_requests"
  | "cf_cpu_errors"
  | "cf_r2_storage"
  | "cf_r2_class_a"
  | "cf_r2_class_b";

export type SourceResult =
  | {
      status: "ok";
      meters: Meter[];
      plan?: string | null;
      noteKey?: "sbApiUnavailable" | undefined;
      dashboardUrl?: string | undefined;
    }
  | { status: "not_configured"; missing: string[] }
  | { status: "error"; code: string };

export type UsageMeters = { supabase: SourceResult; cloudflare: SourceResult; checkedAt: string };

/** Supabase Free plan quotas (used when the billing API gives no included quantity). */
export const SUPABASE_FREE: Record<string, number> = {
  sb_egress_uncached: 5 * GB,
  sb_egress_cached: 5 * GB,
  sb_storage: 1 * GB,
  sb_mau: 50_000,
  sb_functions: 500_000,
  sb_realtime_messages: 2_000_000,
  sb_realtime_peak: 200,
};

/** Cloudflare Workers Free + R2 free tier. */
export const CLOUDFLARE_FREE = {
  requestsPerDay: 100_000,
  r2StorageBytes: 10 * GB,
  r2ClassAPerMonth: 1_000_000,
  r2ClassBPerMonth: 10_000_000,
};

export function meterPercent(used: number, limit: number): number {
  if (!Number.isFinite(used) || used <= 0 || !Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

/** Start of today and of the month, plus the next resets, all in UTC. */
export function utcWindows(now: Date) {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  return {
    dayStart: new Date(Date.UTC(y, m, d)),
    nextDay: new Date(Date.UTC(y, m, d + 1)),
    monthStart: new Date(Date.UTC(y, m, 1)),
    nextMonth: new Date(Date.UTC(y, m + 1, 1)),
  };
}

/** Whole days left until `iso` (0 = today), never negative. */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const ms = new Date(iso).getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.floor(ms / 86_400_000);
}

/** Hours left (rounded up) — for daily counters. */
export function hoursUntil(iso: string, now: Date = new Date()): number {
  const ms = new Date(iso).getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.ceil(ms / 3_600_000);
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  if (n >= GB) return `${(n / GB).toFixed(2)} GB`;
  return `${(n / 1_000_000).toFixed(1)} MB`;
}

export function formatCount(n: number): string {
  return Math.round(Number.isFinite(n) ? n : 0).toLocaleString("en-IN");
}

export function formatMeterValue(n: number, unit: MeterUnit): string {
  return unit === "bytes" ? formatBytes(n) : formatCount(n);
}

/* ---------------- Cloudflare ---------------- */

/** R2 operation classes (Cloudflare pricing). Delete/abort calls are free. */
const R2_CLASS_A = new Set([
  "ListBuckets",
  "PutBucket",
  "ListObjects",
  "PutObject",
  "CopyObject",
  "CompleteMultipartUpload",
  "CreateMultipartUpload",
  "LifecycleStorageTierTransition",
  "ListMultipartUploads",
  "UploadPart",
  "UploadPartCopy",
  "ListParts",
  "PutBucketEncryption",
  "PutBucketCors",
  "PutBucketLifecycleConfiguration",
  "PutBucketStorageClass",
]);
const R2_CLASS_B = new Set([
  "HeadBucket",
  "HeadObject",
  "GetObject",
  "UsageSummary",
  "GetBucketEncryption",
  "GetBucketLocation",
  "GetBucketCors",
  "GetBucketLifecycleConfiguration",
]);

export function r2Class(actionType: string): "A" | "B" | null {
  if (R2_CLASS_A.has(actionType)) return "A";
  if (R2_CLASS_B.has(actionType)) return "B";
  return null;
}

export const CLOUDFLARE_QUERY = `query LpUsage($acc: String!, $dayStart: Time!, $monthStart: Time!, $now: Time!) {
  viewer {
    accounts(filter: { accountTag: $acc }) {
      workers: workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: $dayStart, datetime_leq: $now }) {
        sum { requests errors }
        dimensions { status }
      }
      r2ops: r2OperationsAdaptiveGroups(limit: 1000, filter: { datetime_geq: $monthStart, datetime_leq: $now }) {
        sum { requests }
        dimensions { actionType }
      }
      r2store: r2StorageAdaptiveGroups(limit: 1000, filter: { datetime_geq: $dayStart, datetime_leq: $now }, orderBy: [datetime_DESC]) {
        max { payloadSize metadataSize }
        dimensions { bucketName datetime }
      }
    }
  }
}`;

type CfAccount = {
  workers?: { sum?: { requests?: number }; dimensions?: { status?: string } }[];
  r2ops?: { sum?: { requests?: number }; dimensions?: { actionType?: string } }[];
  r2store?: {
    max?: { payloadSize?: number; metadataSize?: number };
    dimensions?: { bucketName?: string; datetime?: string };
  }[];
};

/** Cloudflare GraphQL answer → meters. Throws "LP_CF_<reason>" on an error body. */
export function parseCloudflare(body: unknown, now: Date): Meter[] {
  const b = body as {
    data?: { viewer?: { accounts?: CfAccount[] } };
    errors?: { message?: string }[];
  };
  if (b?.errors?.length)
    throw new Error(`LP_CF_${(b.errors[0]?.message ?? "error").slice(0, 120)}`);
  const acc = b?.data?.viewer?.accounts?.[0];
  if (!acc) throw new Error("LP_CF_NO_ACCOUNT");
  const w = utcWindows(now);

  let requests = 0;
  let cpuErrors = 0;
  for (const r of acc.workers ?? []) {
    const n = Number(r.sum?.requests ?? 0);
    requests += n;
    if (r.dimensions?.status === "exceededResources") cpuErrors += n;
  }
  let classA = 0;
  let classB = 0;
  for (const r of acc.r2ops ?? []) {
    const c = r2Class(r.dimensions?.actionType ?? "");
    if (c === "A") classA += Number(r.sum?.requests ?? 0);
    if (c === "B") classB += Number(r.sum?.requests ?? 0);
  }
  // Latest reading per bucket (rows are newest first), summed over buckets.
  const seen = new Set<string>();
  let r2Bytes = 0;
  for (const r of acc.r2store ?? []) {
    const key = r.dimensions?.bucketName ?? "";
    if (seen.has(key)) continue;
    seen.add(key);
    r2Bytes += Number(r.max?.payloadSize ?? 0) + Number(r.max?.metadataSize ?? 0);
  }

  const day = w.nextDay.toISOString();
  const month = w.nextMonth.toISOString();
  return [
    {
      id: "cf_requests",
      used: requests,
      limit: CLOUDFLARE_FREE.requestsPerDay,
      unit: "count",
      reset: "daily_utc",
      resetAt: day,
    },
    {
      id: "cf_cpu_errors",
      used: cpuErrors,
      limit: 0,
      unit: "count",
      reset: "daily_utc",
      resetAt: day,
    },
    {
      id: "cf_r2_storage",
      used: r2Bytes,
      limit: CLOUDFLARE_FREE.r2StorageBytes,
      unit: "bytes",
      reset: "never",
      resetAt: null,
    },
    {
      id: "cf_r2_class_a",
      used: classA,
      limit: CLOUDFLARE_FREE.r2ClassAPerMonth,
      unit: "count",
      reset: "monthly_utc",
      resetAt: month,
    },
    {
      id: "cf_r2_class_b",
      used: classB,
      limit: CLOUDFLARE_FREE.r2ClassBPerMonth,
      unit: "count",
      reset: "monthly_utc",
      resetAt: month,
    },
  ];
}

/* ---------------- Supabase ---------------- */

export type SbRate = {
  meter?: string;
  variant?: string | null;
  unit?: { base_units?: number };
  included?: { quantity?: number };
};

export type SbSubscription = {
  data?: {
    attributes?: {
      billing_cycle?: { start?: string; end?: string };
      plan?: { id?: string; name?: string };
      rates?: SbRate[];
    };
  };
};

export type SbMeterBody = {
  data?: {
    attributes?: {
      aggregation?: string;
      summary?: { quantity?: number; variants?: { variant?: string; quantity?: number }[] };
      buckets?: { quantity?: number }[];
    };
  };
};

/** The Supabase meters we show: [our id, Supabase meter, variant]. */
export const SUPABASE_METERS: [MeterId, string, string | null][] = [
  ["sb_egress_uncached", "egress", "uncached"],
  ["sb_egress_cached", "egress", "cached"],
  ["sb_storage", "storage_size", null],
  ["sb_mau", "monthly_active_users", null],
  ["sb_functions", "function_invocations", null],
  ["sb_realtime_messages", "realtime_messages", null],
  ["sb_realtime_peak", "realtime_peak_connections", null],
];

/** Included quantity for a meter from the plan, in base units; free-plan default otherwise. */
export function includedFor(
  id: MeterId,
  meter: string,
  variant: string | null,
  rates: SbRate[] = [],
): number {
  const r = rates.find((x) => x.meter === meter && (variant ? x.variant === variant : !x.variant));
  const q = Number(r?.included?.quantity);
  if (Number.isFinite(q) && q > 0) return q * (Number(r?.unit?.base_units) || 1);
  return SUPABASE_FREE[id] ?? 0;
}

/** Value of one Supabase meter reply. Sizes use the latest hour, not GB-hours. */
export function meterQuantity(body: SbMeterBody, meter: string, variant: string | null): number {
  const a = body?.data?.attributes;
  if (!a) return 0;
  if (variant) {
    const v = a.summary?.variants?.find((x) => x.variant === variant);
    return Number(v?.quantity ?? 0);
  }
  if (meter === "storage_size" && a.aggregation === "sum") {
    const last = [...(a.buckets ?? [])].reverse().find((x) => Number(x.quantity) > 0);
    return Number(last?.quantity ?? 0);
  }
  return Number(a.summary?.quantity ?? 0);
}

/** Supabase project ref from the project URL (https://<ref>.supabase.co). */
export function projectRef(url: string | undefined): string | null {
  const m = /^https:\/\/([a-z0-9]{10,40})\.supabase\.co/i.exec(url ?? "");
  return m ? m[1]! : null;
}
