import { useQuery } from "@tanstack/react-query";
import { Eraser } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import { BALANCE_FIELDS, formatINR, type BalanceRow } from "@/lib/booking-helpers";
import { getSupabase } from "@/lib/supabase";
import { dialogClass } from "./BranchSettingsDialog";
import { useOwnerActions } from "./BookingDialogs";

type Entry = BalanceRow & { name: string; seat_no: string | null };

function daysAgo(today: string, n: number) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** Bookings that started in the last 30 days (not already removed), newest first. */
function useRecentBookings(branchId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["dues", branchId, "recent-entries"],
    enabled: !!branchId && enabled,
    staleTime: 0,
    queryFn: async (): Promise<Entry[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("booking_balances")
        .select(BALANCE_FIELDS)
        .eq("branch_id", branchId!)
        .neq("status", "cancelled")
        .gte("start_date", daysAgo(todayIST(), 30))
        .order("start_date", { ascending: false })
        .limit(60);
      if (error) throw error;
      const rows = (data ?? []) as BalanceRow[];
      const sIds = [...new Set(rows.map((r) => r.student_id))];
      const seatIds = [...new Set(rows.map((r) => r.seat_id).filter(Boolean))] as string[];
      const [st, se] = await Promise.all([
        sIds.length
          ? supabase.from("students").select("id, name").in("id", sIds)
          : Promise.resolve({ data: [], error: null }),
        seatIds.length
          ? supabase.from("seats").select("id, seat_no").in("id", seatIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (st.error) throw st.error;
      if (se.error) throw se.error;
      const names = new Map(
        ((st.data ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]),
      );
      const seats = new Map(
        ((se.data ?? []) as { id: string; seat_no: string }[]).map((s) => [s.id, s.seat_no]),
      );
      return rows.map((r) => ({
        ...r,
        name: names.get(r.student_id) ?? "—",
        seat_no: r.seat_id ? (seats.get(r.seat_id) ?? null) : null,
      }));
    },
  });
}

/** Analytics → "Wrong or test entry?": pick a recent booking and remove it everywhere. */
export function FixEntriesCard({ branchId }: { branchId: string }) {
  const { t, i18n } = useTranslation();
  const owner = useOwnerActions();
  const [open, setOpen] = useState(false);
  const list = useRecentBookings(branchId, open);

  return (
    <section className="bg-card shadow-soft rounded-[20px] p-4">
      <div className="flex items-start gap-3">
        <Eraser className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{t("analytics.fix.title")}</h2>
          <p className="text-muted-foreground mt-1 text-xs">{t("analytics.fix.help")}</p>
        </div>
      </div>
      <Button
        variant="outline"
        className="mt-3 min-h-11 w-full rounded-full"
        onClick={() => setOpen(true)}
      >
        {t("analytics.fix.open")}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("analytics.fix.listTitle")}</DialogTitle>
            <DialogDescription>{t("analytics.fix.help")}</DialogDescription>
          </DialogHeader>
          {list.isLoading ? (
            <p className="text-muted-foreground text-sm">{t("fees.loading")}</p>
          ) : list.isError ? (
            <p className="text-destructive text-sm">{t("fees.loadError")}</p>
          ) : (list.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("analytics.fix.empty")}</p>
          ) : (
            <ul className="grid gap-2">
              {(list.data ?? []).map((r) => (
                <li
                  key={r.booking_id}
                  className="bg-muted flex items-center justify-between gap-3 rounded-xl p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{r.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {r.seat_no ? t("seats.seatTitle", { seat: r.seat_no }) : t("fees.general")} ·{" "}
                      {formatDate(r.start_date, i18n.language)} ·{" "}
                      {t(`analytics.fix.status.${r.status}`)}
                    </p>
                    <p className="text-xs font-semibold">
                      {t("analytics.fix.paid", { amount: formatINR(Number(r.paid)) })}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive min-h-11 shrink-0 rounded-full"
                    onClick={() => {
                      setOpen(false);
                      owner.openLeave({ bookingId: r.booking_id, name: r.name, reason: "wrong" });
                    }}
                  >
                    {t("analytics.fix.pick")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
