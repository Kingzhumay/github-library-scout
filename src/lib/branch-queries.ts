import { useQuery } from "@tanstack/react-query";
import { todayIST } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
import type { BookingRow, SeatRow, ShiftRow } from "@/lib/seat-helpers";
import { compareSeatNo } from "@/lib/seat-helpers";
import { versioned } from "@/lib/versioned-query";
import { isObjMap, isRows } from "@/lib/version-cache";

const STALE = 5 * 60 * 1000;

export function useShifts(branchId: string | undefined) {
  return useQuery({
    queryKey: ["shifts", branchId],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<ShiftRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["shifts"],
        sub: `shifts:${branchId}`,
        isData: isRows<ShiftRow>,
        fetcher: async (): Promise<ShiftRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("shifts")
            .select("id, branch_id, name, start_time, end_time, bit")
            .eq("branch_id", branchId!)
            .order("start_time");
          if (error) throw error;
          return (data ?? []) as ShiftRow[];
        },
      }),
  });
}

export function useSeats(branchId: string | undefined) {
  return useQuery({
    queryKey: ["seats", branchId],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<SeatRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["seats"],
        sub: `seats:${branchId}`,
        isData: isRows<SeatRow>,
        fetcher: async (): Promise<SeatRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("seats")
            .select("id, seat_no")
            .eq("branch_id", branchId!)
            .limit(2000);
          if (error) throw error;
          return ((data ?? []) as SeatRow[]).sort((a, b) => compareSeatNo(a.seat_no, b.seat_no));
        },
      }),
  });
}

/** Active bookings that have not ended yet (created from the booking dialog). */
export function useActiveBookings(branchId: string | undefined) {
  return useQuery({
    queryKey: ["bookings", "active", branchId],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<BookingRow[]> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "students"],
        sub: `active:${branchId}:${todayIST()}`,
        isData: isRows<BookingRow>,
        fetcher: async (): Promise<BookingRow[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("bookings")
            .select(
              "id, seat_id, student_id, slot_mask, start_date, end_date, student:students(name, phone, thumb_path, photo_path)",
            )
            .eq("branch_id", branchId!)
            .eq("status", "active")
            .gte("end_date", todayIST())
            .limit(3000);
          if (error) throw error;
          return (data ?? []) as unknown as BookingRow[];
        },
      }),
  });
}

/** Keeps branches.total_seats equal to the number of seat rows. */
export async function syncTotalSeats(branchId: string): Promise<void> {
  const supabase = getSupabase();
  if (!supabase) return;
  const { count, error } = await supabase
    .from("seats")
    .select("id", { count: "exact", head: true })
    .eq("branch_id", branchId);
  if (error) throw error;
  const { error: upErr } = await supabase
    .from("branches")
    .update({ total_seats: count ?? 0 })
    .eq("id", branchId);
  if (upErr) throw upErr;
}

export type SeatDue = { kind: "regular" | "general" | "trial"; balance_due: number };

/** Fee status for each active booking of the branch (Paid / Unpaid / Trial on seat cards). */
export function useSeatDues(branchId: string | undefined) {
  return useQuery({
    queryKey: ["dues", "seats", branchId],
    enabled: !!branchId,
    staleTime: STALE,
    queryFn: (): Promise<Record<string, SeatDue>> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "payments"],
        sub: `seat-dues:${branchId}`,
        isData: isObjMap<SeatDue>,
        fetcher: async (): Promise<Record<string, SeatDue>> => {
          const supabase = getSupabase();
          if (!supabase) return {};
          const { data, error } = await supabase
            .from("booking_balances")
            .select("booking_id, kind, balance_due")
            .eq("branch_id", branchId!)
            .eq("status", "active")
            .limit(3000);
          if (error) throw error;
          const out: Record<string, SeatDue> = {};
          for (const r of (data ?? []) as {
            booking_id: string;
            kind: SeatDue["kind"];
            balance_due: number | string;
          }[])
            out[r.booking_id] = { kind: r.kind, balance_due: Number(r.balance_due) || 0 };
          return out;
        },
      }),
  });
}
