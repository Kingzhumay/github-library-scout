/**
 * 27 Dec: waiting list. Pure helpers (tested): which seats are free for a waiting
 * person's shifts, and the ready WhatsApp "seat khali hai" message.
 */
export type WaitRow = {
  id: string;
  branch_id: string;
  name: string;
  phone: string | null;
  shift_mask: number | null;
  note: string | null;
  status: "waiting" | "notified" | "joined" | "removed";
  created_at: string;
};

type Running = { seat_id: string | null; slot_mask: number }[];
type Seat = { id: string; seat_no: string };

/** Booked shift bits per seat (running bookings only). */
export function bookedMasks(running: Running): Map<string, number> {
  const m = new Map<string, number>();
  for (const b of running) if (b.seat_id) m.set(b.seat_id, (m.get(b.seat_id) ?? 0) | b.slot_mask);
  return m;
}

/**
 * Seats free for `mask` (every wanted shift empty). `mask` null = any shift: the seat
 * has at least one empty shift. `allBits` = OR of the branch's shift bits.
 */
export function freeSeatsFor(
  seats: Seat[],
  booked: Map<string, number>,
  mask: number | null,
  allBits: number,
): Seat[] {
  const full = allBits || 15;
  return seats
    .filter((s) => {
      const used = booked.get(s.id) ?? 0;
      return mask ? (used & mask) === 0 : (used & full) !== full;
    })
    .sort((a, b) => a.seat_no.localeCompare(b.seat_no, undefined, { numeric: true }));
}

export function seatListLabel(seats: Seat[], max = 5): string {
  const shown = seats.slice(0, max).map((s) => s.seat_no);
  return seats.length > max ? `${shown.join(", ")} +${seats.length - max}` : shown.join(", ");
}

export function waitlistMessage(
  v: { name: string; library: string; seats: string; shifts: string },
  lang: string,
): string {
  const l = lang === "hi" ? "hi" : lang === "hinglish" ? "hinglish" : "en";
  const seats = v.seats ? ` (${v.seats})` : "";
  const shifts = v.shifts ? ` · ${v.shifts}` : "";
  return {
    en: `Hello ${v.name} 🙏\nGood news! A seat is now free at *${v.library}*${seats}${shifts}.\nReply or visit soon to book it before it goes.\n– ${v.library}`,
    hi: `नमस्ते ${v.name} 🙏\nखुशखबरी! *${v.library}* में सीट खाली हो गई है${seats}${shifts}।\nसीट पक्की करने के लिए जल्दी आएँ या जवाब दें।\n– ${v.library}`,
    hinglish: `Namaste ${v.name} 🙏\nKhushkhabri! *${v.library}* me seat khali ho gayi hai${seats}${shifts}.\nSeat pakki karne ke liye jaldi aayein ya reply karein.\n– ${v.library}`,
  }[l];
}
