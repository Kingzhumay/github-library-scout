/**
 * Step 9.1a — public free-seat map (no login), pure helpers.
 *
 * Source = SQL `lp_seat_map(branch)` (8.1b): today's taken shift bits per seat, no names,
 * no phone, no student / booking ids. The Worker reads it with the service key and keeps the
 * answer in the Cloudflare cache for ~1 minute, so Supabase is asked at most once per minute
 * per library (per Cloudflare location). A closed library (8.7b / 8.8b: suspended without
 * "Student app" kept on, or plan over) returns no seats, only the "library closed" note.
 */
import { libraryState, type LibraryState } from "@/lib/student-login-helpers";

/** Cache life of one library's public map (seconds). */
export const SEAT_MAP_CACHE_SECONDS = 60;
/** Bump when the cached shape changes, so old copies are never read. */
export const SEAT_MAP_CACHE_VERSION = 1;

export type PublicShift = { bit: number; name: string; start: string; end: string };
export type PublicSeat = { id: string; no: string; taken: number };

export type PublicSeatMap =
  | {
      open: true;
      branchId: string;
      library: string;
      branch: string;
      today: string;
      shifts: PublicShift[];
      seats: PublicSeat[];
    }
  | {
      open: false;
      branchId: string;
      library: string;
      branch: string;
      today: string;
      closed: Exclude<LibraryState, "live">;
    };

/** What `lp_seat_map` returns (jsonb). */
export type RawSeatMap = {
  branch_id?: unknown;
  branch_name?: unknown;
  library_name?: unknown;
  today?: unknown;
  shifts?: unknown;
  seats?: unknown;
};

export type SeatMapOrg = {
  suspended?: boolean | null;
  plan_expiry?: string | null;
  suspend_keep_on?: unknown;
};

export const seatMapCacheUrl = (branchId: string) =>
  `https://lp-seat-map.cache/v${SEAT_MAP_CACHE_VERSION}/${encodeURIComponent(branchId)}`;

const str = (v: unknown) => (typeof v === "string" ? v : "");
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0);

/**
 * Raw SQL map + library row → the public answer. Keeps only the fields the public page needs
 * (a closed library sends no seat list at all). Unknown / broken values become safe defaults.
 */
export function toPublicSeatMap(
  raw: RawSeatMap,
  org: SeatMapOrg | null | undefined,
  todayIST: string,
): PublicSeatMap {
  const base = {
    branchId: str(raw.branch_id),
    library: str(raw.library_name),
    branch: str(raw.branch_name),
    today: str(raw.today) || todayIST,
  };
  const state = libraryState(org, todayIST);
  if (state !== "live") return { ...base, open: false, closed: state };
  const shifts = (Array.isArray(raw.shifts) ? raw.shifts : [])
    .map((s) => s as { bit?: unknown; name?: unknown; start?: unknown; end?: unknown })
    .map((s) => ({ bit: int(s.bit), name: str(s.name), start: str(s.start), end: str(s.end) }))
    .filter((s) => s.bit > 0);
  const seats = (Array.isArray(raw.seats) ? raw.seats : [])
    .map((s) => s as { id?: unknown; seat_no?: unknown; taken?: unknown })
    .map((s) => ({ id: str(s.id), no: str(s.seat_no), taken: int(s.taken) }))
    .filter((s) => s.id !== "");
  return { ...base, open: true, shifts, seats };
}

/** All shift bits of the library OR-ed together ("full day"). No shifts = 0. */
export function allShiftsMask(shifts: PublicShift[]): number {
  return shifts.reduce((m, s) => m | s.bit, 0);
}

/**
 * Is the seat free for this shift mask? A seat is taken only for overlapping shifts
 * (spec 9.4). Mask 0 (library without shifts) = free only when nothing is booked.
 */
export function seatFreeFor(seat: Pick<PublicSeat, "taken">, mask: number): boolean {
  return mask === 0 ? seat.taken === 0 : (seat.taken & mask) === 0;
}

/** Free / occupied count for one shift mask (or the whole day with `allShiftsMask`). */
export function seatCounts(seats: PublicSeat[], mask: number): { free: number; taken: number } {
  let free = 0;
  for (const s of seats) if (seatFreeFor(s, mask)) free++;
  return { free, taken: seats.length - free };
}
