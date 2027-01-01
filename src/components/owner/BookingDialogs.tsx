import { withFreshLoads } from "@/lib/version-cache";
import { UpiQr } from "@/components/owner/UpiQr";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  PiggyBank,
  FileDown,
  Loader2,
  MessageCircle,
  Phone,
  Search,
  UserPlus,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { openWaitlist } from "@/lib/waitlist-queries";
import { isNetworkError, newPaymentId, queueFee } from "@/lib/offline-fees";
import { useSeats, useShifts } from "@/lib/branch-queries";
import {
  BALANCE_FIELDS,
  bookingErrorCode,
  bookingTotal,
  defaultEndDate,
  formatINR,
  freezeDays,
  receiptVars,
  slotMask,
  toAmount,
  toggleBit,
  whatsappUrl,
  type BalanceRow,
  type BookingStatus,
  type PaymentMode,
} from "@/lib/booking-helpers";
import {
  useLibraryName,
  useStudentBalances,
  useStudentPicker,
  type StudentLite,
} from "@/lib/booking-queries";
import { hhmm, type ShiftBit } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import type { ReceiptInfo } from "@/lib/receipt-message";
import { ReceiptPanel } from "./ReceiptPanel";
import { logRefund, moveCredit, refundPaid, useStudentBookings } from "@/lib/credit-actions";
import {
  bookingDays,
  creditSources,
  overlappingActive,
  spreadCredit,
  totalCredit,
  unusedPaid,
  usedDays,
  usedValue,
} from "@/lib/credit-helpers";
import { dialogClass } from "./BranchSettingsDialog";
import { BookingDialog } from "./NewBookingDialog";
import { StudentFormDialog } from "./StudentFormDialog";
import { StudentAvatar } from "./StudentAvatar";
import { useStudentPhotoUrls } from "@/lib/student-photos";
import { showSaveError } from "@/lib/save-guard";

// ---------- Context: open booking / payment / freeze from anywhere in the owner app ----------

export type PaymentPreset = { student?: StudentLite | undefined; bookingId?: string | undefined };
export type FreezeTarget = { bookingId: string; label: string };
export type LeaveTarget = {
  bookingId: string;
  name: string;
  /** Preselected reason, e.g. "wrong" when opened from Analytics → Fix an entry. */
  reason?: "done" | "left" | "wrong" | undefined;
};

type OwnerActions = {
  /** Admission / new booking; a student can come preselected. */
  openBooking: (seatId?: string, student?: StudentLite) => void;
  /** Add a student; "Book a seat now" continues straight into the booking. */
  openAddStudent: () => void;
  openPayment: (preset?: PaymentPreset) => void;
  openFreeze: (target: FreezeTarget) => void;
  /** Mark a booking as left, with keep-as-credit / refund for unused paid days. */
  openLeave: (target: LeaveTarget) => void;
  setBookingStatus: (
    bookingId: string,
    status: Extract<BookingStatus, "ended" | "left">,
  ) => Promise<boolean>;
};

const noop = () => {};
const Ctx = createContext<OwnerActions>({
  openBooking: noop,
  openAddStudent: noop,
  openPayment: noop,
  openFreeze: noop,
  openLeave: noop,
  setBookingStatus: async () => false,
});
export const useOwnerActions = () => useContext(Ctx);

export function useRefreshBookings() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["bookings"] }),
      queryClient.invalidateQueries({ queryKey: ["dues"] }),
      queryClient.invalidateQueries({ queryKey: ["payments"] }),
      // Step 6.7: analytics is a daily report; a change made while it is on screen builds it again.
      withFreshLoads(() => queryClient.invalidateQueries({ queryKey: ["analytics"] })),
      queryClient.invalidateQueries({ queryKey: ["home"] }),
      queryClient.invalidateQueries({ queryKey: ["refunds"] }),
    ]);
}

/** 27 Dec: after a seat gets free, point to the waiting list when anyone waits. */
function useWaitlistNudge() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { branch } = useBranch();
  return () => {
    const waiting = queryClient.getQueryData<unknown[]>(["waitlist", branch?.id]);
    if (waiting?.length)
      toast(t("sa27.wait.seatFreed", { count: waiting.length }), {
        action: { label: t("sa27.wait.open"), onClick: openWaitlist },
        duration: 8000,
      });
  };
}

export function OwnerActionsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const nudgeWaitlist = useWaitlistNudge();
  const refresh = useRefreshBookings();
  const { branch } = useBranch();
  const [booking, setBooking] = useState<{
    seatId?: string | undefined;
    student?: StudentLite | undefined;
  } | null>(null);
  // Student form: `seatId` set when it was opened from the booking form (+ New student).
  const [addStudent, setAddStudent] = useState<{
    fromBooking: boolean;
    seatId?: string | undefined;
  } | null>(null);
  const [payment, setPayment] = useState<PaymentPreset | null>(null);
  const [freeze, setFreeze] = useState<FreezeTarget | null>(null);
  const [leave, setLeave] = useState<LeaveTarget | null>(null);

  const value = useMemo<OwnerActions>(
    () => ({
      openBooking: (seatId, student) => setBooking({ seatId, student }),
      openAddStudent: () => setAddStudent({ fromBooking: false }),
      openPayment: (preset) => setPayment(preset ?? {}),
      openFreeze: (target) => setFreeze(target),
      openLeave: (target) => setLeave(target),
      setBookingStatus: async (bookingId, status) => {
        const supabase = getSupabase();
        if (!supabase) return false;
        const { error } = await supabase.from("bookings").update({ status }).eq("id", bookingId);
        if (error) {
          toast.error(t(`fees.err.${bookingErrorCode(error)}`));
          return false;
        }
        toast.success(t(status === "left" ? "fees.markedLeft" : "fees.ended"));
        // 27 Dec: a seat just got free — nudge to the waiting list if anyone waits.
        nudgeWaitlist();
        await refresh();
        return true;
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <BookingDialog
        open={!!booking}
        seatId={booking?.seatId}
        presetStudent={booking?.student}
        onOpenChange={(o) => !o && setBooking(null)}
        onAddStudent={() => {
          setAddStudent({ fromBooking: true, seatId: booking?.seatId });
          setBooking(null);
        }}
      />
      {branch && (
        <StudentFormDialog
          open={!!addStudent}
          branchId={branch.id}
          student={null}
          offerBooking={!addStudent?.fromBooking}
          onOpenChange={(o) => {
            if (o) return;
            // Cancelled from the booking form: go back to it.
            if (addStudent?.fromBooking) setBooking({ seatId: addStudent.seatId });
            setAddStudent(null);
          }}
          onCreated={(s, bookNow) => {
            const seatId = addStudent?.seatId;
            const back = addStudent?.fromBooking;
            setAddStudent(null);
            if (back || bookNow) setBooking({ seatId, student: s });
          }}
        />
      )}
      <PaymentDialog
        open={!!payment}
        preset={payment ?? {}}
        onOpenChange={(o) => !o && setPayment(null)}
      />
      <FreezeDialog target={freeze} onClose={() => setFreeze(null)} />
      <LeaveDialog target={leave} onClose={() => setLeave(null)} />
    </Ctx.Provider>
  );
}

// ---------- Small shared pieces ----------

export const selectClass =
  "lp-select border-input bg-background min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

export function StudentPicker({
  branchId,
  value,
  onChange,
  onAddNew,
}: {
  branchId: string;
  value: StudentLite | null;
  onChange: (s: StudentLite | null) => void;
  /** Shows a "+ New student" tile (admission: add and book in one go). */
  onAddNew?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(id);
  }, [input]);
  const list = useStudentPicker(branchId, search, !value);
  const rows = useMemo(() => list.data ?? [], [list.data]);
  const photoRows = useMemo(
    () =>
      [...rows, ...(value ? [value] : [])].map((s) => ({
        id: s.id,
        thumb_path: s.thumb_path ?? null,
        photo_path: s.photo_path ?? null,
      })),
    [rows, value],
  );
  const photos = useStudentPhotoUrls(photoRows, "thumb");

  if (value) {
    return (
      <div className="bg-muted flex items-center gap-3 rounded-2xl px-3 py-3">
        <StudentAvatar name={value.name} url={photos.data?.[value.id]} className="size-11" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{value.name}</p>
          {value.phone && (
            <p className="text-muted-foreground flex items-center gap-1 text-xs">
              <Phone className="size-3" aria-hidden />
              {value.phone}
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 rounded-full"
          onClick={() => onChange(null)}
        >
          {t("fees.change")}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search
          className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
          aria-hidden
        />
        <Input
          id="pick-student"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("students.search")}
          autoComplete="off"
          className="min-h-11 pl-9"
        />
      </div>
      <ul className="grid max-h-64 grid-cols-1 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">
        {onAddNew && (
          <li>
            <button
              type="button"
              onClick={onAddNew}
              className="border-primary/50 text-primary hover:bg-primary/5 flex min-h-16 w-full items-center gap-3 rounded-2xl border-2 border-dashed px-3 text-left text-sm font-semibold"
            >
              <span className="bg-primary/10 flex size-11 shrink-0 items-center justify-center rounded-full">
                <UserPlus className="size-5" strokeWidth={1.75} aria-hidden />
              </span>
              {t("admit.newStudent")}
            </button>
          </li>
        )}
        {list.isLoading && (
          <li className="text-muted-foreground px-2 py-2 text-sm">{t("fees.loading")}</li>
        )}
        {list.data?.length === 0 && (
          <li className="text-muted-foreground px-2 py-2 text-sm">{t("fees.noStudents")}</li>
        )}
        {rows.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onChange(s)}
              className="bg-card hover:border-primary/60 hover:bg-accent shadow-soft flex min-h-16 w-full items-center gap-3 rounded-2xl border px-3 text-left"
            >
              <StudentAvatar name={s.name} url={photos.data?.[s.id]} className="size-11" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{s.name}</span>
                <span className="text-muted-foreground flex items-center gap-1 text-xs">
                  <Phone className="size-3 shrink-0" aria-hidden />
                  {s.phone || t("admit.noPhone")}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ModeToggle({
  value,
  onChange,
}: {
  value: PaymentMode;
  onChange: (m: PaymentMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex gap-2" role="radiogroup" aria-label={t("fees.mode")}>
      {(["cash", "upi"] as const).map((m) => (
        <Button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          variant={value === m ? "default" : "outline"}
          className="min-h-11 flex-1 rounded-full"
          onClick={() => onChange(m)}
        >
          {t(`fees.${m}`)}
        </Button>
      ))}
    </div>
  );
}

// New booking / admission lives in ./NewBookingDialog.

// ---------- Collect fee ----------

type Receipt = ReceiptInfo;

export function PaymentDialog({
  open,
  preset,
  onOpenChange,
}: {
  open: boolean;
  preset: PaymentPreset;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const { branch, limits, isOwner } = useBranch();
  const refresh = useRefreshBookings();
  const library = useLibraryName(branch?.org_id);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const [bookingId, setBookingId] = useState("");
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [paidOn, setPaidOn] = useState(todayIST());
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const seats = useSeats(branch?.id);
  const balances = useStudentBalances(student?.id);
  const history = useStudentBookings(student?.id, open && isOwner);
  const [moving, setMoving] = useState(false);
  const paySources = useMemo(
    () => (isOwner ? creditSources(history.data ?? [], todayIST(), bookingId) : []),
    [history.data, isOwner, bookingId],
  );
  const payCredit = totalCredit(paySources);

  useEffect(() => {
    if (!open) return;
    setStudent(preset.student ?? null);
    setBookingId(preset.bookingId ?? "");
    setAmount("");
    setMode("cash");
    setPaidOn(todayIST());
    setFrom("");
    setTo("");
    setError(null);
    setReceipt(null);
  }, [open, preset]);

  // Pick a booking once balances load, and fill the amount with what is left to pay.
  useEffect(() => {
    const rows = balances.data;
    if (!rows) return;
    const chosen =
      rows.find((r) => r.booking_id === bookingId) ??
      rows.find((r) => Number(r.balance_due) > 0) ??
      rows[0];
    if (!chosen) return;
    if (chosen.booking_id !== bookingId) setBookingId(chosen.booking_id);
    setAmount(String(Math.max(0, Number(chosen.balance_due))));
    setFrom(chosen.start_date);
    setTo(chosen.end_date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balances.data]);

  if (!branch) return null;

  const onBooking = (id: string) => {
    setBookingId(id);
    const row = balances.data?.find((r) => r.booking_id === id);
    setAmount(row ? String(Math.max(0, Number(row.balance_due))) : "");
    setFrom(row?.start_date ?? "");
    setTo(row?.end_date ?? "");
  };

  const chosenRow = balances.data?.find((r) => r.booking_id === bookingId);
  const chosenDue = Math.max(0, Number(chosenRow?.balance_due ?? 0));
  const carry = Math.min(payCredit, chosenDue);

  const useOldMoney = async () => {
    const supabase = getSupabase();
    if (!supabase || !chosenRow || carry <= 0) return;
    setMoving(true);
    setError(null);
    try {
      let moved = 0;
      for (const part of spreadCredit(paySources, carry)) {
        moved += await moveCredit(supabase, {
          fromBookingId: part.booking_id,
          toBookingId: chosenRow.booking_id,
          amount: part.take,
          periodFrom: chosenRow.start_date,
          periodTo: chosenRow.end_date,
        });
      }
      toast.success(t("fees.credit.moved", { amount: formatINR(moved) }));
      await refresh();
    } catch {
      setError(t("fees.credit.moveFailed"));
    } finally {
      setMoving(false);
    }
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!limits.on.fees) return setError(t("fees.err.LOCKED"));
    if (!student) return setError(t("fees.invalid.student"));
    const value = toAmount(amount);
    if (value <= 0) return setError(t("fees.invalid.amount"));
    if (!paidOn) return setError(t("fees.invalid.dates"));
    if ((from && !to) || (!from && to) || (from && to && to < from))
      return setError(t("fees.invalid.period"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    try {
      setError(null);
      const row = {
        id: newPaymentId(),
        branch_id: branch.id,
        student_id: student.id,
        booking_id: bookingId || null,
        amount: value,
        mode,
        paid_on: paidOn,
        period_from: from || null,
        period_to: to || null,
      };
      // 27 Dec: no net → keep it on this phone and send it when the net is back.
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      const res = offline
        ? null
        : await supabase.from("payments").insert(row).select("invoice_no").single();
      setBusy(false);
      const data = res?.data;
      const err = res?.error;
      const queued = offline || isNetworkError(err);
      if (queued) {
        queueFee(row, student.name);
        toast(t("sa27.offline.saved"));
      } else if (err) return setError(t(`fees.err.${bookingErrorCode(err)}`));
      setReceipt({
        invoice: (data as { invoice_no: string | null } | null)?.invoice_no ?? null,
        amount: value,
        mode,
        paid_on: paidOn,
        period_from: from || null,
        period_to: to || null,
        student,
        ...(chosenRow
          ? {
              seat: chosenRow.seat_id
                ? (seats.data?.find((x) => x.id === chosenRow.seat_id)?.seat_no ?? null)
                : null,
              totalFee: Number(chosenRow.total_due) || 0,
              balanceDue: Math.max(0, Number(chosenRow.balance_due) - value),
            }
          : {}),
      });
      await refresh();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        {receipt ? (
          <ReceiptPanel
            receipt={receipt}
            library={library.data || branch.name}
            branch={{ name: branch.name, address: branch.address ?? null }}
            onDone={() => onOpenChange(false)}
          />
        ) : (
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("actions.collectFee")}</DialogTitle>
              <DialogDescription>{t("fees.collectHelp")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="pick-student">{t("fees.student")}</Label>
              <StudentPicker
                branchId={branch.id}
                value={student}
                onChange={(s) => {
                  setStudent(s);
                  setBookingId("");
                  setAmount("");
                }}
              />
            </div>
            {student && (
              <Field id="pay-booking" label={t("fees.booking")}>
                <select
                  id="pay-booking"
                  value={bookingId}
                  onChange={(e) => onBooking(e.target.value)}
                  className={selectClass}
                >
                  <option value="">{t("fees.noBooking")}</option>
                  {(balances.data ?? []).map((b) => (
                    <option key={b.booking_id} value={b.booking_id}>
                      {formatDate(b.start_date, i18n.language)} –{" "}
                      {formatDate(b.end_date, i18n.language)} ·{" "}
                      {t("fees.dueShort", {
                        amount: formatINR(Math.max(0, Number(b.balance_due))),
                      })}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {student && bookingId && carry > 0 && (
              <div className="space-y-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
                <p className="flex items-start gap-2 font-semibold">
                  <PiggyBank className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                  {t("fees.credit.title", { amount: formatINR(payCredit) })}
                </p>
                <p className="text-muted-foreground text-xs">{t("fees.credit.payHelp")}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="bg-background min-h-11 w-full rounded-full"
                  disabled={moving || !limits.on.fees}
                  onClick={useOldMoney}
                >
                  {moving && <Loader2 className="animate-spin" aria-hidden />}
                  {t("fees.credit.useNow", { amount: formatINR(carry) })}
                </Button>
              </div>
            )}
            <Field id="pay-amount" label={t("fees.amount")}>
              <div className="relative">
                <span className="text-muted-foreground pointer-events-none absolute inset-y-0 left-4 flex items-center text-lg font-semibold">
                  ₹
                </span>
                <Input
                  id="pay-amount"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="min-h-12 rounded-xl pl-9 text-lg font-semibold"
                />
              </div>
            </Field>
            <div className="space-y-1.5">
              <span className="text-sm font-medium">{t("fees.mode")}</span>
              <ModeToggle value={mode} onChange={setMode} />
            </div>
            {mode === "upi" &&
              (branch.upi_id || branch.upi_qr ? (
                <div className="space-y-2 text-center">
                  <p className="text-muted-foreground text-xs">{t("x27.pay.scan")}</p>
                  <UpiQr
                    upiId={branch.upi_id}
                    qr={branch.upi_qr}
                    payee={library.data || branch.name}
                    amount={toAmount(amount) || undefined}
                    note={student?.name ?? undefined}
                  />
                </div>
              ) : (
                <p className="bg-muted rounded-xl px-4 py-3 text-xs">{t("x27.pay.noUpi")}</p>
              ))}
            <Field id="pay-date" label={t("fees.paidOn")}>
              <Input
                id="pay-date"
                type="date"
                value={paidOn}
                onChange={(e) => setPaidOn(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </Field>
            <fieldset className="bg-muted/50 border-border min-w-0 space-y-3 rounded-2xl border p-4">
              <legend className="sr-only">{t("fees.periodTitle")}</legend>
              <div className="flex items-start gap-2">
                <CalendarRange
                  className="text-primary mt-0.5 size-5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">{t("fees.periodTitle")}</p>
                  <p className="text-muted-foreground text-xs">{t("fees.periodHelp")}</p>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="pay-from" label={t("fees.periodFrom")}>
                  <Input
                    id="pay-from"
                    type="date"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className="bg-background min-h-11 rounded-xl px-3"
                  />
                </Field>
                <Field id="pay-to" label={t("fees.periodTo")}>
                  <Input
                    id="pay-to"
                    type="date"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    className="bg-background min-h-11 rounded-xl px-3"
                  />
                </Field>
              </div>
            </fieldset>
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={() => onOpenChange(false)}
              >
                {t("libraries.cancel")}
              </Button>
              <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                {t("fees.collectSave")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- Freeze ----------

export function FreezeDialog({
  target,
  onClose,
}: {
  target: FreezeTarget | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const refresh = useRefreshBookings();
  const [from, setFrom] = useState(todayIST());
  const [to, setTo] = useState(todayIST());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setFrom(todayIST());
    setTo(todayIST());
    setReason("");
    setError(null);
  }, [target]);

  const days = from && to && to >= from ? freezeDays(from, to) : 0;

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    if (days <= 0) return setError(t("fees.invalid.dates"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    try {
      setError(null);
      const { error: err } = await supabase.from("booking_freezes").insert({
        booking_id: target.bookingId,
        from_date: from,
        to_date: to,
        days,
        reason: reason.trim() || null,
      });
      setBusy(false);
      if (err) return setError(t(`fees.err.${bookingErrorCode(err)}`));
      toast.success(t("fees.frozen", { days }));
      await refresh();
      onClose();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={cn(dialogClass)}>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("fees.freezeTitle")}</DialogTitle>
            <DialogDescription>
              {t("fees.freezeHelp", { label: target?.label ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="fz-from" label={t("fees.start")}>
              <Input
                id="fz-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="min-h-11"
              />
            </Field>
            <Field id="fz-to" label={t("fees.end")}>
              <Input
                id="fz-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-11"
              />
            </Field>
          </div>
          <Field id="fz-reason" label={t("fees.reason")}>
            <Input
              id="fz-reason"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-h-11"
            />
          </Field>
          {days > 0 && (
            <p className="text-muted-foreground text-sm">{t("fees.freezeDays", { days })}</p>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={onClose}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t("fees.freezeSave")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Mark as left (mid-season) ----------

function useBookingBalance(bookingId: string | undefined) {
  return useQuery({
    queryKey: ["dues", "booking", bookingId],
    enabled: !!bookingId,
    // Step 6.5 exception: money dialog, balance must be exact before Mark as left. 1 booking, only while open.
    staleTime: 0,
    queryFn: async (): Promise<BalanceRow | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data, error } = await supabase
        .from("booking_balances")
        .select(BALANCE_FIELDS)
        .eq("booking_id", bookingId!)
        .maybeSingle();
      if (error) throw error;
      return (data as BalanceRow | null) ?? null;
    },
  });
}

type CloseReason = "done" | "left" | "wrong";

/** A choice card used by the seat-closing dialog. */
function ChoiceCard({
  checked,
  onSelect,
  title,
  help,
}: {
  checked: boolean;
  onSelect: () => void;
  title: string;
  help: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onSelect}
      className={cn(
        "rounded-xl border p-3 text-left text-sm",
        checked ? "border-primary bg-primary/10" : "border-border",
      )}
    >
      <span className="block font-semibold">{title}</span>
      <span className="text-muted-foreground block text-xs">{help}</span>
    </button>
  );
}

/**
 * "Free the seat": one place for the three ways a booking stops.
 * - done  → status ended (time over)
 * - left  → status left, with keep-as-credit / refund for unused paid days
 * - wrong → (owner) wrong or test entry: payments removed, booking cancelled,
 *           optionally the student goes to the recycle bin, so Fees and Analytics
 *           no longer count it.
 */
export function LeaveDialog({
  target,
  onClose,
}: {
  target: LeaveTarget | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { isOwner, limits } = useBranch();
  const refresh = useRefreshBookings();
  const queryClient = useQueryClient();
  const nudgeWaitlist = useWaitlistNudge();
  const row = useBookingBalance(target?.bookingId);
  const b = row.data;
  const history = useStudentBookings(b?.student_id, !!target && !!b);
  const [reason, setReason] = useState<CloseReason>("left");
  const [choice, setChoice] = useState<"keep" | "refund">("keep");
  const [refund, setRefund] = useState("");
  const [removeStudent, setRemoveStudent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayIST();
  const paid = Number(b?.paid ?? 0);
  const unused = b ? unusedPaid(b, today) : 0;
  const otherBookings = (history.data ?? []).filter(
    (x) => x.booking_id !== target?.bookingId && x.status !== "cancelled",
  ).length;
  const name = target?.name ?? "";

  useEffect(() => {
    if (!target) return;
    setReason(target.reason === "wrong" && !isOwner ? "left" : (target.reason ?? "left"));
    setChoice("keep");
    setError(null);
  }, [target, isOwner]);
  useEffect(() => {
    setRefund(unused > 0 ? String(unused) : "");
  }, [unused]);
  // A student added only for this entry goes too, unless they have other bookings.
  useEffect(() => {
    setRemoveStudent(otherBookings === 0);
  }, [otherBookings, target]);

  const removeWrongEntry = async () => {
    if (!target || !b) return;
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    try {
      setError(null);
      try {
        const before = await supabase
          .from("payments")
          .select("amount, mode, invoice_no")
          .eq("booking_id", target.bookingId)
          .limit(200);
        const pay = await supabase.from("payments").delete().eq("booking_id", target.bookingId);
        if (pay.error) throw pay.error;
        const rows = (before.data ?? []) as {
          amount: number;
          mode: PaymentMode;
          invoice_no: string | null;
        }[];
        const sum = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
        if (sum > 0)
          await logRefund(supabase, {
            branch_id: b.branch_id,
            student_id: b.student_id,
            booking_id: target.bookingId,
            amount: sum,
            mode: rows[0]!.mode,
            kind: "correction",
            invoice_no:
              rows
                .map((r) => r.invoice_no)
                .filter(Boolean)
                .join(", ") || null,
            note: null,
          });
        const bk = await supabase
          .from("bookings")
          .update({ status: "cancelled" })
          .eq("id", target.bookingId);
        if (bk.error) throw bk.error;
        if (removeStudent && otherBookings === 0) {
          const st = await supabase
            .from("students")
            .update({ deleted_at: new Date().toISOString() })
            .eq("id", b.student_id);
          if (st.error) throw st.error;
        }
        toast.success(t("fees.stop.wrongDone"));
      } catch {
        toast.error(t("fees.stop.wrongFailed"));
      }
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ["students"] })]);
      setBusy(false);
      onClose();
    } catch (err) {
      showSaveError(err, () => void removeWrongEntry());
    } finally {
      setBusy(false);
    }
  };

  const onConfirm = async () => {
    if (!target || !b) return;
    // 8.8b: ending a booking = students; removing / refunding money also needs fees.
    if (!limits.on.students) return setError(t("fees.err.LOCKED"));
    if ((reason === "wrong" || choice === "refund") && !limits.on.fees)
      return setError(t("fees.err.LOCKED"));
    if (reason === "wrong") return removeWrongEntry();
    const amount = choice === "refund" && unused > 0 ? toAmount(refund) : 0;
    if (choice === "refund" && unused > 0 && (amount <= 0 || amount > paid))
      return setError(t("fees.leave.refundInvalid", { max: formatINR(paid) }));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    try {
      setError(null);
      const status = reason === "done" ? "ended" : "left";
      const { error: err } = await supabase
        .from("bookings")
        .update({ status })
        .eq("id", target.bookingId);
      if (err) {
        setBusy(false);
        return setError(t(`fees.err.${bookingErrorCode(err)}`));
      }
      if (amount > 0) {
        try {
          const done = await refundPaid(supabase, { bookingId: target.bookingId, amount });
          toast.success(t("fees.leave.refunded", { amount: formatINR(done) }));
        } catch {
          toast.error(t("fees.leave.refundFailed"));
        }
      } else {
        toast.success(t(status === "left" ? "fees.markedLeft" : "fees.ended"));
        // 27 Dec: a seat just got free — nudge to the waiting list if anyone waits.
        nudgeWaitlist();
      }
      await refresh();
      setBusy(false);
      onClose();
    } catch (err) {
      showSaveError(err, () => void onConfirm());
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <div className="space-y-4">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("fees.leave.title", { name })}</DialogTitle>
            <DialogDescription>{t("fees.stop.title")}</DialogDescription>
          </DialogHeader>
          {row.isLoading || !b ? (
            <p className="text-muted-foreground text-sm">{t("fees.loading")}</p>
          ) : (
            <>
              <div className="grid gap-2" role="radiogroup" aria-label={t("fees.stop.title")}>
                <ChoiceCard
                  checked={reason === "done"}
                  onSelect={() => setReason("done")}
                  title={t("fees.stop.done")}
                  help={t("fees.stop.doneHelp")}
                />
                <ChoiceCard
                  checked={reason === "left"}
                  onSelect={() => setReason("left")}
                  title={t("fees.stop.left")}
                  help={t("fees.stop.leftHelp")}
                />
                {isOwner && (
                  <ChoiceCard
                    checked={reason === "wrong"}
                    onSelect={() => setReason("wrong")}
                    title={t("fees.stop.wrong")}
                    help={t("fees.stop.wrongHelp")}
                  />
                )}
              </div>

              {reason === "wrong" ? (
                <div className="bg-destructive/10 space-y-2 rounded-xl px-4 py-3 text-sm">
                  <p className="font-semibold">
                    {paid > 0
                      ? t("fees.stop.wrongPay", { amount: formatINR(paid) })
                      : t("fees.stop.wrongNoPay")}
                  </p>
                  {otherBookings === 0 && !history.isLoading && (
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 shrink-0"
                        checked={removeStudent}
                        onChange={(e) => setRemoveStudent(e.target.checked)}
                      />
                      <span>{t("fees.stop.wrongStudent", { name })}</span>
                    </label>
                  )}
                </div>
              ) : (
                <>
                  <dl className="bg-muted grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 rounded-xl px-4 py-3 text-sm">
                    <dt className="text-muted-foreground">{t("fees.leave.paid")}</dt>
                    <dd className="text-right font-semibold">{formatINR(paid)}</dd>
                    <dt className="text-muted-foreground">
                      {t("fees.leave.used", { used: usedDays(b, today), days: bookingDays(b) })}
                    </dt>
                    <dd className="text-right font-semibold">{formatINR(usedValue(b, today))}</dd>
                    <dt className="font-semibold">{t("fees.leave.unused")}</dt>
                    <dd className="text-right font-extrabold text-emerald-600 dark:text-emerald-400">
                      {formatINR(unused)}
                    </dd>
                  </dl>
                  {unused > 0 && (
                    <div
                      className="grid gap-2"
                      role="radiogroup"
                      aria-label={t("fees.leave.unused")}
                    >
                      <ChoiceCard
                        checked={choice === "keep"}
                        onSelect={() => setChoice("keep")}
                        title={t("fees.leave.keep")}
                        help={t("fees.leave.keepHelp", { name })}
                      />
                      {isOwner && (
                        <ChoiceCard
                          checked={choice === "refund"}
                          onSelect={() => setChoice("refund")}
                          title={t("fees.leave.refund")}
                          help={t("fees.leave.refundHelp")}
                        />
                      )}
                    </div>
                  )}
                  {choice === "refund" && unused > 0 && (
                    <Field id="lv-refund" label={t("fees.leave.refundAmount")}>
                      <Input
                        id="lv-refund"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={paid}
                        value={refund}
                        onChange={(e) => setRefund(e.target.value)}
                        className="min-h-11"
                      />
                    </Field>
                  )}
                </>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={busy}
              onClick={onClose}
            >
              {t("libraries.cancel")}
            </Button>
            <Button
              type="button"
              variant={reason === "done" ? "default" : "destructive"}
              className="min-h-11 rounded-full"
              disabled={busy || !b}
              onClick={onConfirm}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t(reason === "wrong" ? "fees.stop.confirmWrong" : "fees.stop.confirm")}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
