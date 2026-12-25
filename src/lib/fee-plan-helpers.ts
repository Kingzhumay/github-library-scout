import { addDays } from "@/lib/admin-data";
import { defaultEndDate } from "@/lib/booking-helpers";
import { SHIFT_BITS, type BookingRow, type ShiftBit, type ShiftRow } from "@/lib/seat-helpers";

export type FeePlanKind = "monthly" | "trial";

/** A row of public.fee_plans (made by the library on the Plans & shifts page). */
export type FeePlan = {
  id: string;
  branch_id: string;
  name: string;
  kind: FeePlanKind;
  months: number | null;
  days: number | null;
  /** monthly: full fee of the plan · trial: fee per day */
  price: number;
  locker_fee: number;
  slot_mask: number | null;
  active: boolean;
  sort: number;
};

export const FEE_PLAN_FIELDS =
  "id, branch_id, name, kind, months, days, price, locker_fee, slot_mask, active, sort";

/** Default rate for a paid trial when the library has not made a trial plan. */
export const DEFAULT_TRIAL_PER_DAY = 50;
export const DEFAULT_TRIAL_DAYS = 3;

/** End date after `months` months, minus a day (1 Jan + 2 months -> 28/29 Feb). */
export function endAfterMonths(start: string, months: number): string {
  let end = start;
  let from = start;
  for (let i = 0; i < Math.max(1, Math.floor(months)); i++) {
    end = defaultEndDate(from);
    from = addDays(end, 1);
  }
  return end;
}

/** Inclusive: 3 days from 10 Jan ends 12 Jan. */
export function endAfterDays(start: string, days: number): string {
  return addDays(start, Math.max(1, Math.floor(days)) - 1);
}

/** Trial fee: days × per-day rate. */
export function trialFee(days: number, perDay: number): number {
  const d = Math.max(0, Math.floor(days));
  return Math.round(d * Math.max(0, perDay) * 100) / 100;
}

/**
 * Built-in choices used until the library makes its own plans:
 * 1 / 2 / 3 / 6 months at the branch default fee × months, plus a ₹50/day paid trial.
 */
export function builtInPlans(branchId: string, defaultFee: number | null): FeePlan[] {
  const fee = Math.max(0, Number(defaultFee) || 0);
  const monthly = [1, 2, 3, 6].map((m, i) => ({
    id: `builtin-${m}m`,
    branch_id: branchId,
    name: "",
    kind: "monthly" as const,
    months: m,
    days: null,
    price: fee * m,
    locker_fee: 0,
    slot_mask: null,
    active: true,
    sort: i,
  }));
  return [
    ...monthly,
    {
      id: "builtin-trial",
      branch_id: branchId,
      name: "",
      kind: "trial",
      months: null,
      days: DEFAULT_TRIAL_DAYS,
      price: DEFAULT_TRIAL_PER_DAY,
      locker_fee: 0,
      slot_mask: null,
      active: true,
      sort: 99,
    },
  ];
}

export type PlanInput = {
  name: string;
  kind: FeePlanKind;
  length: string;
  price: string;
  locker: string;
};

/** First problem with a plan form, or null. */
export function validatePlan(p: PlanInput): "name" | "length" | "price" | null {
  if (p.name.trim().length < 1 || p.name.trim().length > 40) return "name";
  const len = Number(p.length);
  const max = p.kind === "monthly" ? 24 : 60;
  if (!Number.isInteger(len) || len < 1 || len > max) return "length";
  const price = Number(p.price);
  if (p.price.trim() === "" || !Number.isFinite(price) || price < 0) return "price";
  const locker = Number(p.locker || 0);
  if (!Number.isFinite(locker) || locker < 0) return "price";
  return null;
}

// ---------- Shifts ----------

const toMin = (t: string) => {
  const [h = "0", m = "0"] = t.split(":");
  return Number(h) * 60 + Number(m);
};

/** Minute ranges of a shift; a shift past midnight (22:00–06:00) becomes two ranges. */
function ranges(s: Pick<ShiftRow, "start_time" | "end_time">): [number, number][] {
  const a = toMin(s.start_time);
  const b = toMin(s.end_time);
  if (b > a) return [[a, b]];
  return [
    [a, 1440],
    [0, b],
  ];
}

/** True when two shifts share any minute. Touching (12:00–12:00) is fine. */
export function shiftsOverlap(
  a: Pick<ShiftRow, "start_time" | "end_time">,
  b: Pick<ShiftRow, "start_time" | "end_time">,
): boolean {
  return ranges(a).some(([s1, e1]) => ranges(b).some(([s2, e2]) => s1 < e2 && s2 < e1));
}

/** The first other shift whose time overlaps the new times, if any. */
export function overlappingShift<S extends Pick<ShiftRow, "id" | "start_time" | "end_time">>(
  shifts: S[],
  times: { start_time: string; end_time: string },
  exceptId?: string,
): S | undefined {
  return shifts.find((s) => s.id !== exceptId && shiftsOverlap(s, times));
}

// ---------- Seat use per shift ----------

/**
 * Who holds each shift of a seat in [start, end]. Same rule as the database:
 * an active booking on the seat whose dates overlap blocks the shifts it covers.
 */
export function seatShiftHolders(
  seatId: string,
  bookings: BookingRow[],
  start: string,
  end: string,
): Map<ShiftBit, string> {
  const out = new Map<ShiftBit, string>();
  for (const b of bookings) {
    if (b.seat_id !== seatId || b.start_date > end || b.end_date < start) continue;
    for (const bit of SHIFT_BITS) {
      if ((b.slot_mask & bit) !== 0 && !out.has(bit)) out.set(bit, b.student?.name ?? "—");
    }
  }
  return out;
}

/** Shift bits of `dayMask` that are still free on the seat. */
export function freeShiftBits(dayMask: number, holders: Map<ShiftBit, string>): ShiftBit[] {
  return SHIFT_BITS.filter((b) => (dayMask & b) !== 0 && !holders.has(b));
}
