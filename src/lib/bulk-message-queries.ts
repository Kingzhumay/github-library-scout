import { useQuery } from "@tanstack/react-query";
import { buildRecipients, type BookingLite, type Recipient } from "@/lib/bulk-message-helpers";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { isRows } from "@/lib/version-cache";
import { todayIST } from "@/lib/admin-data";
import { STALE_MS } from "@/lib/refresh";

/** All active students of the branch with their current booking, for WhatsApp messages. */
export function useMessageRecipients(branchId: string | undefined) {
  return useQuery({
    queryKey: ["dues", "message-recipients", branchId],
    enabled: !!branchId,
    staleTime: STALE_MS,
    queryFn: (): Promise<Recipient[]> =>
      versioned({
        branchId: branchId!,
        lists: ["students", "bookings", "payments", "seats"],
        sub: `recipients:${branchId}:${todayIST()}`,
        isData: isRows<Recipient>,
        fetcher: async (): Promise<Recipient[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const [st, bk] = await Promise.all([
            supabase
              .from("students")
              .select("id, name, phone, joined_on")
              .eq("branch_id", branchId!)
              .is("deleted_at", null)
              .eq("status", "active")
              .order("name")
              .limit(2000),
            supabase
              .from("booking_balances")
              .select(
                "student_id, seat_id, start_date, end_date, days_left, total_due, balance_due",
              )
              .eq("branch_id", branchId!)
              .eq("status", "active")
              .limit(5000),
          ]);
          if (st.error) throw st.error;
          if (bk.error) throw bk.error;
          const bookings = (bk.data ?? []) as BookingLite[];
          const seatIds = [...new Set(bookings.map((b) => b.seat_id).filter(Boolean))] as string[];
          const seats = new Map<string, string>();
          if (seatIds.length) {
            const se = await supabase.from("seats").select("id, seat_no").in("id", seatIds);
            if (se.error) throw se.error;
            for (const s of (se.data ?? []) as { id: string; seat_no: string }[])
              seats.set(s.id, s.seat_no);
          }
          return buildRecipients(
            (st.data ?? []) as {
              id: string;
              name: string;
              phone: string | null;
              joined_on: string;
            }[],
            bookings,
            seats,
          );
        },
      }),
  });
}
