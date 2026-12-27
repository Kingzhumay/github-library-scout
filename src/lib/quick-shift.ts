/** Helpers for the one-tap "Full shift / Half shift" setup (lp_setup_full_half_shifts). */

export type HalfTimes = {
  firstStart: string;
  firstEnd: string;
  secondStart: string;
  secondEnd: string;
};

export const DEFAULT_HALF_TIMES: HalfTimes = {
  firstStart: "08:00",
  firstEnd: "14:00",
  secondStart: "14:00",
  secondEnd: "20:00",
};

/** Same rule as the database: each half starts before it ends, 1st ends before 2nd starts. */
export function validHalfTimes(h: HalfTimes): boolean {
  const ok = (v: string) => /^\d{2}:\d{2}$/.test(v);
  if (![h.firstStart, h.firstEnd, h.secondStart, h.secondEnd].every(ok)) return false;
  return h.firstStart < h.firstEnd && h.secondStart < h.secondEnd && h.firstEnd <= h.secondStart;
}

const CODES = [
  "LP_BAD_TIMES",
  "LP_SHIFTS_EXIST",
  "LP_LIMIT_SHIFTS",
  "LP_LOCKED",
  "LP_FORBIDDEN",
  "LP_BAD_NAME",
] as const;

export function quickShiftErrorCode(err: unknown): (typeof CODES)[number] | "FAILED" {
  const msg = ((err ?? {}) as { message?: string }).message ?? "";
  return CODES.find((c) => msg.includes(c)) ?? "FAILED";
}
