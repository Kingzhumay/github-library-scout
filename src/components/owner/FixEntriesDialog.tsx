import { useQuery } from "@tanstack/react-query";
import { Eraser, Receipt } from "lucide-react";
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
import {
  BALANCE_FIELDS,
  formatINR,
  type BalanceRow,
  type PaymentMode,
} from "@/lib/booking-helpers";
import { getSupabase } from "@/lib/supabase";
import { dialogClass } from "./BranchSettingsDialog";
import { useOwnerActions } from "./BookingDialogs";
import { HelpTip } from "./HelpTip";
import { PaymentFixDialog, type FixPaymentTarget } from "./PaymentFixDialog";
import { versioned } from "@/lib/versioned-query";
import { isRows } from "@/lib/version-cache";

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
    // Step 6.5 exception: versioned, so reopening costs only the ~0.3 KB version call.
    staleTime: 0,
    queryFn: (): Promise<Entry[]> =>
      versioned({
        branchId: branchId!,
        lists: ["bookings", "payments", "students", "seats"],
        sub: `recent-entries:${branchId}:${todayIST()}`,
        isData: isRows<Entry>,
        fetcher: async (): Promise<Entry[]> => {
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
      }),
  });
}

type RecentPay = {
  id: string;
  student_id: string;
  booking_id: string | null;
  amount: number;
  mode: PaymentMode;
  paid_on: string;
  invoice_no: string | null;
  student: { name: string } | null;
};

/** Payments saved in the last 30 days, newest first. */
function useRecentPayments(branchId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["payments", branchId, "recent-fix"],
    enabled: !!branchId && enabled,
    // Step 6.5 exception: versioned, so reopening costs only the ~0.3 KB version call.
    staleTime: 0,
    queryFn: (): Promise<RecentPay[]> =>
      versioned({
        branchId: branchId!,
        lists: ["payments", "students"],
        sub: `recent-fix:${branchId}:${todayIST()}`,
        isData: isRows<RecentPay>,
        fetcher: async (): Promise<RecentPay[]> => {
          const supabase = getSupabase();
          if (!supabase) return [];
          const { data, error } = await supabase
            .from("payments")
            .select(
              "id, student_id, booking_id, amount, mode, paid_on, invoice_no, student:students(name)",
            )
            .eq("branch_id", branchId!)
            .gte("paid_on", daysAgo(todayIST(), 30))
            .order("created_at", { ascending: false })
            .limit(60);
          if (error) throw error;
          return (data ?? []) as unknown as RecentPay[];
        },
      }),
  });
}

/**
 * Analytics → "Corrections": refund or remove a payment, or delete a booking
 * that was entered by mistake. Numbers on this page update right after.
 */
export function FixEntriesCard({ branchId }: { branchId: string }) {
  const { t, i18n } = useTranslation();
  const owner = useOwnerActions();
  const [open, setOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [fix, setFix] = useState<FixPaymentTarget | null>(null);
  const list = useRecentBookings(branchId, open);
  const pays = useRecentPayments(branchId, payOpen);

  return (
    <section className="bg-card shadow-soft rounded-[20px] p-4">
      <div className="flex items-start gap-3">
        <Eraser className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{t("analytics.fix.title")}</h2>
          <p className="text-muted-foreground mt-1 text-xs">{t("analytics.fix.help")}</p>
        </div>
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            className="min-h-11 flex-1 rounded-full"
            onClick={() => setPayOpen(true)}
          >
            <Receipt strokeWidth={1.75} aria-hidden />
            {t("analytics.fix.openPayment")}
          </Button>
          <HelpTip text={t("help.items.refund.text")} />
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            className="min-h-11 flex-1 rounded-full"
            onClick={() => setOpen(true)}
          >
            <Eraser strokeWidth={1.75} aria-hidden />
            {t("analytics.fix.open")}
          </Button>
          <HelpTip text={t("help.items.incorrectEntry.text")} />
        </div>
      </div>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("analytics.fix.payListTitle")}</DialogTitle>
            <DialogDescription>{t("analytics.fix.payHelp")}</DialogDescription>
          </DialogHeader>
          {pays.isLoading ? (
            <p className="text-muted-foreground text-sm">{t("fees.loading")}</p>
          ) : pays.isError ? (
            <p className="text-destructive text-sm">{t("fees.loadError")}</p>
          ) : (pays.data ?? []).length === 0 ? (
            <p className="text-muted-foreground text-sm">{t("analytics.fix.payEmpty")}</p>
          ) : (
            <ul className="grid gap-2">
              {(pays.data ?? []).map((p) => (
                <li
                  key={p.id}
                  className="bg-muted flex items-center justify-between gap-3 rounded-xl p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{p.student?.name ?? "—"}</p>
                    <p className="text-muted-foreground text-xs">
                      {p.invoice_no ?? "—"} · {formatDate(p.paid_on, i18n.language)} ·{" "}
                      {t(`fees.${p.mode}`)}
                    </p>
                    <p className="text-xs font-semibold">{formatINR(Number(p.amount))}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-destructive min-h-11 shrink-0 rounded-full"
                    onClick={() => {
                      setPayOpen(false);
                      setFix({
                        id: p.id,
                        student_id: p.student_id,
                        booking_id: p.booking_id,
                        amount: Number(p.amount),
                        mode: p.mode,
                        paid_on: p.paid_on,
                        invoice_no: p.invoice_no,
                        name: p.student?.name ?? "—",
                      });
                    }}
                  >
                    {t("fees.fix.button")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
      <PaymentFixDialog target={fix} onClose={() => setFix(null)} />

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
