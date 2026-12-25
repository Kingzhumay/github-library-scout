import { addDays } from "@/lib/admin-data";
import { SHIFT_BITS, type ShiftBit } from "@/lib/seat-helpers";

export type PaymentMode = "cash" | "upi";
export type BookingStatus = "active" | "ended" | "left" | "cancelled";

/** A row of the public.booking_balances view. */
export type BalanceRow = {
  booking_id: string;
  branch_id: string;
  student_id: string;
  seat_id: string | null;
  kind: "regular" | "general" | "trial";
  slot_mask: number;
  start_date: string;
  end_date: string;
  status: BookingStatus;
  days_left: number;
  total_due: number;
  paid: number;
  balance_due: number;
};

export const BALANCE_FIELDS =
  "booking_id, branch_id, student_id, seat_id, kind, slot_mask, start_date, end_date, status, days_left, total_due, paid, balance_due";

export type PaymentRow = {
  id: string;
  student_id: string;
  booking_id: string | null;
  amount: number;
  mode: PaymentMode;
  paid_on: string;
  invoice_no: string | null;
  period_from?: string | null;
  period_to?: string | null;
  student: { name: string; phone: string | null } | null;
};

export const PAYMENTS_PAGE_SIZE = 30;

/** OR of the chosen shift bits; 0 when nothing valid is chosen. */
export function slotMask(bits: number[]): number {
  return bits.reduce((m, b) => ((SHIFT_BITS as readonly number[]).includes(b) ? m | b : m), 0);
}

/** Toggle one shift bit in a list of chosen bits. */
export function toggleBit(bits: ShiftBit[], bit: ShiftBit): ShiftBit[] {
  return bits.includes(bit) ? bits.filter((b) => b !== bit) : [...bits, bit].sort((a, b) => a - b);
}

/** Default end date for a new booking: one month minus a day (1 Jan -> 31 Jan). */
export function defaultEndDate(start: string): string {
  const d = new Date(`${start}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 1);
  // 31 Jan + 1 month overflows into March; clamp to the month's last day.
  if (d.getUTCDate() !== day) d.setUTCDate(0);
  return addDays(d.toISOString().slice(0, 10), -1);
}

/** Money from a form field; NaN-safe, never negative, 2 decimals. */
export function toAmount(v: string | number | null | undefined): number {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(/[,₹\s]/g, ""));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

/** Total the student owes for a booking: fee + locker - discount (same as the DB view). */
export function bookingTotal(b: { fee: number; locker_fee: number; discount: number }): number {
  return toAmount(b.fee) + toAmount(b.locker_fee) - toAmount(b.discount);
}

/** ₹ in Indian grouping, e.g. 125000 -> "₹1,25,000". */
export function formatINR(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export type DueBadge = "overdue" | "expiring" | "due" | "ok";

/** Badge for a dues row: expired first, then ending within `soonDays`, then unpaid. */
export function dueBadge(
  row: Pick<BalanceRow, "days_left" | "balance_due">,
  soonDays: number,
): DueBadge {
  if (row.days_left < 0) return "overdue";
  if (row.days_left <= soonDays) return "expiring";
  if (Number(row.balance_due) > 0) return "due";
  return "ok";
}

/** Same rule as the Fees badge query: active and (unpaid or expired today/earlier). */
export function needsAttention(row: Pick<BalanceRow, "status" | "days_left" | "balance_due">) {
  return row.status === "active" && (Number(row.balance_due) > 0 || row.days_left <= 0);
}

/** Sum of the unpaid balances (ignores rows that are fully paid or overpaid). */
export function totalPending(rows: Pick<BalanceRow, "balance_due">[]): number {
  return rows.reduce((s, r) => s + Math.max(0, Number(r.balance_due) || 0), 0);
}

/** First day of the month of `today` (YYYY-MM-DD). */
export const monthStart = (today: string) => `${today.slice(0, 7)}-01`;

/** Inclusive day count of a freeze, matching the DB trigger. */
export function freezeDays(from: string, to: string): number {
  const ms = Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86400000) + 1 : 0;
}

/** Maps a booking/payment DB error to a key under `fees.err`. */
export function bookingErrorCode(err: unknown): string {
  const e = (err ?? {}) as { message?: string; code?: string };
  const msg = e.message ?? "";
  for (const code of ["LP_SEAT_OVERLAP", "LP_GENERAL_FULL", "LP_BOOKING_BRANCH", "LP_IMMUTABLE"])
    if (msg.includes(code)) return code;
  if (e.code === "23514") return "INVALID";
  if (e.code === "42501" || msg.includes("row-level security")) return "LOCKED";
  return "FAILED";
}

/** Values for the WhatsApp receipt text (fees.receiptMsg). */
export function receiptVars(p: {
  name: string;
  library: string;
  amount: number;
  mode: PaymentMode;
  date: string;
  invoice: string | null;
}) {
  return {
    name: p.name,
    library: p.library,
    amount: formatINR(p.amount),
    mode: p.mode === "upi" ? "UPI" : "Cash",
    date: p.date,
    invoice: p.invoice ?? "—",
  };
}

/**
 * Number in the form WhatsApp wants (country code, digits only).
 * Handles "+91 98765 43210", "098765 43210", "0091…" and plain 10-digit Indian numbers.
 * Returns "" when it can't be a real number, so WhatsApp opens the contact picker instead
 * of an "invalid number" error.
 */
export function whatsappNumber(phone: string | null | undefined): string {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) return /^[6-9]/.test(d) ? `91${d}` : "";
  if (d.length === 12 && d.startsWith("91")) return /^91[6-9]/.test(d) ? d : "";
  return d.length >= 11 && d.length <= 15 ? d : "";
}

/** WhatsApp chat link with the message filled in. No usable number opens the contact picker. */
export function whatsappUrl(phone: string | null | undefined, text: string): string {
  const to = whatsappNumber(phone);
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export type DiscountKind = "rs" | "pct";

/**
 * Discount in rupees. "pct" is a percent (0–100) of fee + locker, rounded to the
 * nearest rupee; "rs" is the amount as typed. Never negative, never above the base.
 */
export function discountAmount(kind: DiscountKind, value: number, base: number): number {
  const v = Math.max(0, toAmount(value));
  const b = Math.max(0, toAmount(base));
  if (kind === "pct") return Math.round((b * Math.min(v, 100)) / 100);
  return v;
}

/**
 * "Half day" shift groups: shifts sorted by start time, split into a first and
 * second half. Only for 3+ shifts (with 2 shifts a half day is just one shift).
 * Groups are made of existing shifts, so they never overlap each other.
 */
export function halfDayMasks<S extends { bit: number; start_time: string }>(
  shifts: S[],
): [number, number] | null {
  if (shifts.length < 3) return null;
  const sorted = [...shifts].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const cut = Math.ceil(sorted.length / 2);
  const mask = (list: S[]) => list.reduce((m, s) => m | s.bit, 0);
  return [mask(sorted.slice(0, cut)), mask(sorted.slice(cut))];
}
