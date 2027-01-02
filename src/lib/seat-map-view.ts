/**
 * Step 9.1b — small pure helpers for the public seat map page and the student Seat tab.
 * No network, no storage.
 */
import { allShiftsMask, type PublicShift } from "@/lib/seat-map-helpers";

/** Errors the public seat map can show (anything else = generic "couldn't load"). */
export const SEAT_MAP_ERRORS = [
  "LP_NOT_FOUND",
  "LP_RATE_LIMITED",
  "LP_SEAT_MAP_FAILED",
  "LP_FAILED",
] as const;
export type SeatMapError = (typeof SEAT_MAP_ERRORS)[number];

export function seatMapErrorCode(err: unknown): SeatMapError {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return SEAT_MAP_ERRORS.find((c) => c !== "LP_FAILED" && msg.includes(c)) ?? "LP_FAILED";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A wrong link (not a branch id) never reaches the Worker. */
export const isBranchId = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

/** Path of a library's public map (the entrance QR points here). */
export const publicSeatMapPath = (branchId: string) => `/map/${encodeURIComponent(branchId)}`;

export type ShiftTab = { key: string; mask: number; shift: PublicShift | null };

/**
 * Tabs of the map: one per shift, then "Full day" (all shift bits). A library without
 * shifts gets one "All seats" tab (mask 0 = free only when nothing is booked).
 */
export function shiftTabs(shifts: PublicShift[]): ShiftTab[] {
  if (shifts.length === 0) return [{ key: "all", mask: 0, shift: null }];
  return [
    ...shifts.map((s) => ({ key: `s${s.bit}`, mask: s.bit, shift: s })),
    { key: "full", mask: allShiftsMask(shifts), shift: null },
  ];
}

/** "12:05 pm" in IST. */
export function timeIST(ms: number, lang: string): string {
  return new Date(ms).toLocaleTimeString(lang === "hi" ? "hi-IN" : "en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

/** "06:00" → "6:00" for the shift tab label (keeps anything unexpected as it is). */
export function shortTime(t: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(t);
  return m ? `${Number(m[1])}:${m[2]}` : t;
}
