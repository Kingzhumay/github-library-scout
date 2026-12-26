/**
 * Income meter: "if I have N students (or libraries) paying ₹X a month,
 * what do I earn?" Pure maths so it can be tested.
 */
export type MeterResult = {
  monthly: number;
  yearly: number;
  /** 0–100: how full you are against capacity. */
  pct: number;
  /** Income when every place is filled. */
  full: number;
};

const clampInt = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(Number.isFinite(n) ? n : 0)));

export function incomeMeter(count: number, fee: number, capacity: number): MeterResult {
  const cap = Math.max(1, clampInt(capacity, 1, 1_000_000));
  const c = clampInt(count, 0, 1_000_000);
  const f = Math.max(0, Number.isFinite(fee) ? fee : 0);
  const monthly = Math.round(c * f);
  return {
    monthly,
    yearly: monthly * 12,
    pct: Math.min(100, Math.round((c / cap) * 100)),
    full: Math.round(cap * f),
  };
}

/** Sensible slider top: capacity, but never below the current count. */
export function meterMax(capacity: number, current: number): number {
  return Math.max(1, clampInt(capacity, 1, 1_000_000), clampInt(current, 0, 1_000_000));
}

/** Rounded average of positive numbers, or the fallback when there are none. */
export function averageOr(
  values: (number | string | null | undefined)[],
  fallback: number,
): number {
  const v = values.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (v.length === 0) return fallback;
  return Math.round(v.reduce((a, b) => a + b, 0) / v.length);
}
