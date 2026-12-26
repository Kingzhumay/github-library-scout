import { addDays } from "@/lib/admin-data";
import type { MessageKey } from "@/lib/message-templates";

/** What the message is about. "custom" = the owner types the text for this send. */
export const BULK_CATEGORIES = [
  "fee",
  "advance",
  "late",
  "renew",
  "welcome",
  "rules",
  "custom",
] as const;
export type BulkCategory = (typeof BULK_CATEGORIES)[number];

/** Which students a list shows. */
export const BULK_FILTERS = ["all", "due", "late", "expiring", "new", "noBooking"] as const;
export type BulkFilter = (typeof BULK_FILTERS)[number];

export type Recipient = {
  id: string;
  name: string;
  phone: string | null;
  joinedOn: string;
  seat: string | null;
  /** Latest end date of the student's active bookings. */
  till: string | null;
  /** Days left on that booking (negative = ended). Null without an active booking. */
  daysLeft: number | null;
  /** Unpaid amount across active bookings. */
  balance: number;
  /** Fee of the latest active booking, used for advance / renewal. */
  fee: number;
};

export type BookingLite = {
  student_id: string;
  seat_id: string | null;
  end_date: string;
  days_left: number;
  total_due: number;
  balance_due: number;
};

/** One row per active student, with their latest active booking and total unpaid amount. */
export function buildRecipients(
  students: { id: string; name: string; phone: string | null; joined_on: string }[],
  bookings: BookingLite[],
  seats: Map<string, string>,
): Recipient[] {
  const byStudent = new Map<string, BookingLite[]>();
  for (const b of bookings) {
    const list = byStudent.get(b.student_id) ?? [];
    list.push(b);
    byStudent.set(b.student_id, list);
  }
  return students.map((s) => {
    const list = byStudent.get(s.id) ?? [];
    const latest = list.reduce<BookingLite | null>(
      (best, b) => (!best || b.end_date > best.end_date ? b : best),
      null,
    );
    return {
      id: s.id,
      name: s.name,
      phone: s.phone,
      joinedOn: s.joined_on,
      seat: latest?.seat_id ? (seats.get(latest.seat_id) ?? null) : null,
      till: latest?.end_date ?? null,
      daysLeft: latest ? latest.days_left : null,
      balance: list.reduce((sum, b) => sum + Math.max(0, Number(b.balance_due) || 0), 0),
      fee: latest ? Math.max(0, Number(latest.total_due) || 0) : 0,
    };
  });
}

/** New = joined in the last 7 days (today included). */
export function isNew(r: Recipient, today: string): boolean {
  return r.joinedOn >= addDays(today, -6);
}

export function matchesFilter(
  r: Recipient,
  filter: BulkFilter,
  today: string,
  soonDays: number,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "due":
      return r.balance > 0;
    case "late":
      // Fee still unpaid after the booking ended, or the booking ended without renewal.
      return r.daysLeft !== null && r.daysLeft < 0;
    case "expiring":
      return r.daysLeft !== null && r.daysLeft >= 0 && r.daysLeft <= soonDays;
    case "new":
      return isNew(r, today);
    case "noBooking":
      return r.daysLeft === null;
  }
}

/** The list a message type starts with; the owner can change it. */
export const SUGGESTED_FILTER: Record<BulkCategory, BulkFilter> = {
  fee: "due",
  advance: "expiring",
  late: "late",
  renew: "expiring",
  welcome: "new",
  rules: "all",
  custom: "all",
};

/** Saved template used for each message type ("custom" has none). */
export function templateKey(c: BulkCategory): MessageKey | null {
  return c === "custom" ? null : c;
}

/** Amount to put in {amount}: what is unpaid, or the next fee for advance / renewal. */
export function amountFor(r: Recipient, c: BulkCategory): number {
  if (c === "advance" || c === "renew") return r.fee || r.balance;
  return r.balance;
}
