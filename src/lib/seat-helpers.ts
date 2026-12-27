export const SHIFT_BITS = [1, 2, 4, 8] as const;
export type ShiftBit = (typeof SHIFT_BITS)[number];

export type ShiftRow = {
  id: string;
  branch_id: string;
  name: string;
  start_time: string;
  end_time: string;
  bit: ShiftBit;
};

export type SeatRow = { id: string; seat_no: string };

export type BookingRow = {
  id: string;
  seat_id: string | null;
  student_id?: string;
  slot_mask: number;
  start_date: string;
  end_date: string;
  student: {
    name: string;
    phone?: string | null;
    thumb_path?: string | null;
    photo_path?: string | null;
  } | null;
};

/** Which shift bits a booking mask covers, e.g. 5 -> [1, 4]. */
export function bitsInMask(mask: number): ShiftBit[] {
  return SHIFT_BITS.filter((b) => (mask & b) !== 0);
}

/** OR of all configured shift bits (the "full day" mask for this branch). */
export function fullMask(shifts: Pick<ShiftRow, "bit">[]): number {
  return shifts.reduce((m, s) => m | s.bit, 0);
}

/** Bits not yet used by another shift; keeps `current` selectable when editing. */
export function freeBits(shifts: Pick<ShiftRow, "bit">[], current?: number): ShiftBit[] {
  const used = new Set(shifts.map((s) => s.bit).filter((b) => b !== current));
  return SHIFT_BITS.filter((b) => !used.has(b));
}

/** "07:00:00" -> "07:00" */
export const hhmm = (t: string) => t.slice(0, 5);

/** Booking is running on `today` (inclusive dates). */
export function isCurrent(b: Pick<BookingRow, "start_date" | "end_date">, today: string): boolean {
  return b.start_date <= today && b.end_date >= today;
}

export type SeatState =
  { kind: "free" } | { kind: "booked"; bookings: BookingRow[]; partial: boolean };

/**
 * Seat status for the grid. `filter` is a shift bit, or "all" for the whole day.
 * In "all", a seat booked for only some shifts is `partial`.
 */
export function seatState(
  seatId: string,
  bookings: BookingRow[],
  filter: ShiftBit | "all",
  dayMask: number,
  today: string,
): SeatState {
  const mine = bookings.filter((b) => b.seat_id === seatId && isCurrent(b, today));
  const hits = filter === "all" ? mine : mine.filter((b) => (b.slot_mask & filter) !== 0);
  if (hits.length === 0) return { kind: "free" };
  const covered = hits.reduce((m, b) => m | b.slot_mask, 0);
  const partial = filter === "all" && dayMask > 0 && (covered & dayMask) !== dayMask;
  return { kind: "booked", bookings: hits, partial };
}

/**
 * People on one seat tile: one entry per student (their booking ending last), earliest
 * shift first, so a morning + evening seat shows both students with their own timer.
 */
export function seatPeople(bookings: BookingRow[]): BookingRow[] {
  const byStudent = new Map<string, BookingRow>();
  for (const b of bookings) {
    const key = b.student_id ?? `booking:${b.id}`;
    const prev = byStudent.get(key);
    if (!prev || b.end_date > prev.end_date) byStudent.set(key, b);
  }
  const low = (m: number) => m & -m;
  return [...byStudent.values()].sort(
    (a, b) => low(a.slot_mask) - low(b.slot_mask) || a.end_date.localeCompare(b.end_date),
  );
}

/** Days from today to end date, inclusive of today = 0 left on the last day. */
export function daysLeft(endDate: string, today: string): number {
  const ms = Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`);
  return Math.round(ms / 86400000);
}

/** Natural order: 2 before 10, A2 before A10. */
export function compareSeatNo(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
}

/** Seat numbers prefix+from..prefix+to, skipping ones that already exist (case-insensitive). */
export function bulkSeatNos(
  prefix: string,
  from: number,
  to: number,
  existing: string[],
): string[] {
  const have = new Set(existing.map((s) => s.trim().toLowerCase()));
  const out: string[] = [];
  for (let n = from; n <= to; n++) {
    const no = `${prefix.trim()}${n}`;
    if (!have.has(no.toLowerCase())) out.push(no);
  }
  return out;
}

/** Initials for a seat tile, e.g. "Ravi Kumar" -> "RK". */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/** WiFi is one text column; we keep network on line 1 and password on line 2. */
export function splitWifi(text: string | null): { network: string; password: string } {
  const [network = "", ...rest] = (text ?? "").split("\n");
  return { network, password: rest.join("\n") };
}
export function joinWifi(network: string, password: string): string | null {
  const n = network.trim();
  const p = password.trim();
  if (!n && !p) return null;
  return p ? `${n}\n${p}` : n;
}

/** Maps a Supabase/Postgres error to a translation key under `setup.err`. */
export function setupErrorCode(err: unknown): string {
  const e = (err ?? {}) as { message?: string; code?: string };
  const msg = e.message ?? "";
  if (msg.includes("LP_LIMIT_SEATS")) return "LP_LIMIT_SEATS";
  if (msg.includes("LP_LIMIT_SHIFTS")) return "LP_LIMIT_SHIFTS";
  if (msg.includes("LP_USE_QUICK_SHIFTS")) return "LP_USE_QUICK_SHIFTS";
  if (msg.includes("LP_NO_PLAN")) return "LP_NO_PLAN";
  if (e.code === "23505") return "DUPLICATE";
  if (e.code === "23503") return "IN_USE";
  if (e.code === "42501" || msg.includes("row-level security")) return "LOCKED";
  return "FAILED";
}

/**
 * Seats a booking can move to: every other seat with no active booking that overlaps
 * both its dates and its shifts (the same rule the database trigger enforces).
 */
export function seatsForMove<S extends { id: string; seat_no: string }>(
  seats: S[],
  bookings: BookingRow[],
  moving: Pick<BookingRow, "id" | "seat_id" | "slot_mask" | "start_date" | "end_date">,
): S[] {
  return seats
    .filter((s) => s.id !== moving.seat_id)
    .filter(
      (s) =>
        !bookings.some(
          (b) =>
            b.id !== moving.id &&
            b.seat_id === s.id &&
            (b.slot_mask & moving.slot_mask) !== 0 &&
            b.start_date <= moving.end_date &&
            b.end_date >= moving.start_date,
        ),
    )
    .sort((a, b) => compareSeatNo(a.seat_no, b.seat_no));
}

export type DuesStatus = "paid" | "unpaid" | "trial";
export type DuesFilter = "all" | DuesStatus;
export type OccupancyFilter = "all" | "vacant" | "occupied";

/** Fee status of one booking: trial bookings are "trial", any balance left is "unpaid". */
export function duesStatus(due: { kind: string; balance_due: number } | undefined): DuesStatus {
  if (due?.kind === "trial") return "trial";
  return due && due.balance_due > 0 ? "unpaid" : "paid";
}

/** Seat card shift label: "full" when the booking covers every shift, else the shift names. */
export function shiftLabel(
  mask: number,
  shifts: Pick<ShiftRow, "bit" | "name">[],
): "full" | string {
  const day = fullMask(shifts);
  if (day > 0 && (mask & day) === day) return "full";
  return shifts
    .filter((s) => (mask & s.bit) !== 0)
    .map((s) => s.name)
    .join(" + ");
}

/** Does a seat pass the Status / Dues chips? `statuses` = fee status of each person on it. */
export function seatMatches(
  occupied: boolean,
  statuses: DuesStatus[],
  occ: OccupancyFilter,
  dues: DuesFilter,
): boolean {
  if (occ === "vacant" && occupied) return false;
  if (occ === "occupied" && !occupied) return false;
  if (dues !== "all") return occupied && statuses.includes(dues);
  return true;
}
