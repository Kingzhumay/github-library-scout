import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  CheckCircle2,
  FileDown,
  Loader2,
  MessageCircle,
  Search,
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
import { useSeats, useShifts } from "@/lib/branch-queries";
import {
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
import { downloadInvoicePdf } from "@/lib/invoice-pdf";
import { dialogClass } from "./BranchSettingsDialog";

// ---------- Context: open booking / payment / freeze from anywhere in the owner app ----------

export type PaymentPreset = { student?: StudentLite | undefined; bookingId?: string | undefined };
export type FreezeTarget = { bookingId: string; label: string };

type OwnerActions = {
  openBooking: (seatId?: string) => void;
  openPayment: (preset?: PaymentPreset) => void;
  openFreeze: (target: FreezeTarget) => void;
  setBookingStatus: (
    bookingId: string,
    status: Extract<BookingStatus, "ended" | "left">,
  ) => Promise<boolean>;
};

const noop = () => {};
const Ctx = createContext<OwnerActions>({
  openBooking: noop,
  openPayment: noop,
  openFreeze: noop,
  setBookingStatus: async () => false,
});
export const useOwnerActions = () => useContext(Ctx);

function useRefreshBookings() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["bookings"] }),
      queryClient.invalidateQueries({ queryKey: ["dues"] }),
      queryClient.invalidateQueries({ queryKey: ["payments"] }),
    ]);
}

export function OwnerActionsProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const refresh = useRefreshBookings();
  const [booking, setBooking] = useState<{ seatId?: string | undefined } | null>(null);
  const [payment, setPayment] = useState<PaymentPreset | null>(null);
  const [freeze, setFreeze] = useState<FreezeTarget | null>(null);

  const value = useMemo<OwnerActions>(
    () => ({
      openBooking: (seatId) => setBooking({ seatId }),
      openPayment: (preset) => setPayment(preset ?? {}),
      openFreeze: (target) => setFreeze(target),
      setBookingStatus: async (bookingId, status) => {
        const supabase = getSupabase();
        if (!supabase) return false;
        const { error } = await supabase.from("bookings").update({ status }).eq("id", bookingId);
        if (error) {
          toast.error(t(`fees.err.${bookingErrorCode(error)}`));
          return false;
        }
        toast.success(t(status === "left" ? "fees.markedLeft" : "fees.ended"));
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
        onOpenChange={(o) => !o && setBooking(null)}
      />
      <PaymentDialog
        open={!!payment}
        preset={payment ?? {}}
        onOpenChange={(o) => !o && setPayment(null)}
      />
      <FreezeDialog target={freeze} onClose={() => setFreeze(null)} />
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

function StudentPicker({
  branchId,
  value,
  onChange,
}: {
  branchId: string;
  value: StudentLite | null;
  onChange: (s: StudentLite | null) => void;
}) {
  const { t } = useTranslation();
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setSearch(input), 300);
    return () => clearTimeout(id);
  }, [input]);
  const list = useStudentPicker(branchId, search, !value);

  if (value) {
    return (
      <div className="bg-muted flex items-center justify-between gap-2 rounded-xl px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{value.name}</p>
          {value.phone && <p className="text-muted-foreground text-xs">{value.phone}</p>}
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
      <ul className="max-h-48 space-y-1 overflow-y-auto">
        {list.isLoading && (
          <li className="text-muted-foreground px-2 py-2 text-sm">{t("fees.loading")}</li>
        )}
        {list.data?.length === 0 && (
          <li className="text-muted-foreground px-2 py-2 text-sm">{t("fees.noStudents")}</li>
        )}
        {list.data?.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onChange(s)}
              className="hover:bg-accent flex min-h-11 w-full items-center justify-between rounded-lg px-3 text-left text-sm"
            >
              <span className="font-medium">{s.name}</span>
              <span className="text-muted-foreground text-xs">{s.phone}</span>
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

// ---------- New booking ----------

export function BookingDialog({
  open,
  seatId,
  onOpenChange,
}: {
  open: boolean;
  seatId?: string | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const { branch, limits } = useBranch();
  const refresh = useRefreshBookings();
  const shifts = useShifts(branch?.id);
  const seats = useSeats(branch?.id);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const [seat, setSeat] = useState("");
  const [bits, setBits] = useState<ShiftBit[]>([]);
  const [start, setStart] = useState(todayIST());
  const [end, setEnd] = useState(defaultEndDate(todayIST()));
  const [fee, setFee] = useState("");
  const [locker, setLocker] = useState("");
  const [discount, setDiscount] = useState("");
  const [token, setToken] = useState("");
  const [tokenMode, setTokenMode] = useState<PaymentMode>("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shiftList = shifts.data ?? [];

  useEffect(() => {
    if (!open) return;
    const today = todayIST();
    setStudent(null);
    setSeat(seatId ?? "");
    setBits(shiftList.map((s) => s.bit));
    setStart(today);
    setEnd(defaultEndDate(today));
    setFee(branch?.default_fee != null ? String(branch.default_fee) : "");
    setLocker("");
    setDiscount("");
    setToken("");
    setTokenMode("cash");
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seatId]);

  if (!branch) return null;
  // No shifts set up: the whole day is one slot (bit 1).
  const mask = shiftList.length ? slotMask(bits) : 1;
  const total = bookingTotal({
    fee: toAmount(fee),
    locker_fee: toAmount(locker),
    discount: toAmount(discount),
  });

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!limits.writable) return setError(t("fees.err.LOCKED"));
    if (!student) return setError(t("fees.invalid.student"));
    if (mask === 0) return setError(t("fees.invalid.shift"));
    if (!start || !end || end < start) return setError(t("fees.invalid.dates"));
    if (total < 0) return setError(t("fees.invalid.discount"));
    if (toAmount(token) > total) return setError(t("fees.invalid.token"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    setError(null);
    const tokenAmount = toAmount(token);
    const { data, error: err } = await supabase
      .from("bookings")
      .insert({
        branch_id: branch.id,
        student_id: student.id,
        seat_id: seat || null,
        kind: seat ? "regular" : "general",
        slot_mask: mask,
        start_date: start,
        end_date: end,
        fee: toAmount(fee),
        locker_fee: toAmount(locker),
        discount: toAmount(discount),
        token_amount: tokenAmount,
      })
      .select("id")
      .single();
    if (err || !data) {
      setBusy(false);
      return setError(t(`fees.err.${bookingErrorCode(err)}`));
    }
    // booking_balances counts payments only, so the token paid now is recorded as a payment.
    if (tokenAmount > 0) {
      const { error: payErr } = await supabase.from("payments").insert({
        branch_id: branch.id,
        student_id: student.id,
        booking_id: (data as { id: string }).id,
        amount: tokenAmount,
        mode: tokenMode,
        paid_on: todayIST(),
        period_from: start,
        period_to: end,
      });
      if (payErr) toast.error(t("fees.tokenFailed"));
    }
    await refresh();
    setBusy(false);
    toast.success(t("fees.booked"));
    onOpenChange(false);
  };

  const money = (id: string, label: string, value: string, set: (v: string) => void) => (
    <Field id={id} label={label}>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        value={value}
        onChange={(e) => set(e.target.value)}
        className="min-h-11"
      />
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("actions.newBooking")}</DialogTitle>
            <DialogDescription>{t("fees.bookingHelp")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="pick-student">{t("fees.student")}</Label>
            <StudentPicker branchId={branch.id} value={student} onChange={setStudent} />
          </div>
          <Field id="bk-seat" label={t("fees.seat")}>
            <select
              id="bk-seat"
              value={seat}
              onChange={(e) => setSeat(e.target.value)}
              className={selectClass}
            >
              <option value="">{t("fees.general")}</option>
              {(seats.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {t("seats.seatTitle", { seat: s.seat_no })}
                </option>
              ))}
            </select>
          </Field>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">{t("fees.shifts")}</span>
            {shiftList.length ? (
              <div className="flex flex-wrap gap-2">
                {shiftList.map((s) => (
                  <Button
                    key={s.id}
                    type="button"
                    aria-pressed={bits.includes(s.bit)}
                    variant={bits.includes(s.bit) ? "default" : "outline"}
                    className="min-h-11 rounded-full"
                    onClick={() => setBits((b) => toggleBit(b, s.bit))}
                  >
                    {s.name} {hhmm(s.start_time)}–{hhmm(s.end_time)}
                  </Button>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">{t("fees.fullDay")}</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field id="bk-start" label={t("fees.start")}>
              <Input
                id="bk-start"
                type="date"
                value={start}
                onChange={(e) => {
                  setStart(e.target.value);
                  if (e.target.value) setEnd(defaultEndDate(e.target.value));
                }}
                className="min-h-11"
              />
            </Field>
            <Field id="bk-end" label={t("fees.end")}>
              <Input
                id="bk-end"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="min-h-11"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {money("bk-fee", t("fees.fee"), fee, setFee)}
            {money("bk-locker", t("fees.locker"), locker, setLocker)}
            {money("bk-discount", t("fees.discount"), discount, setDiscount)}
            {money("bk-token", t("fees.token"), token, setToken)}
          </div>
          {toAmount(token) > 0 && <ModeToggle value={tokenMode} onChange={setTokenMode} />}
          <p className="bg-muted rounded-xl px-4 py-3 text-sm">
            {t("fees.totalLine", {
              total: formatINR(total),
              due: formatINR(Math.max(0, total - toAmount(token))),
            })}
          </p>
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
              {t("fees.bookSave")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Collect fee ----------

type Receipt = {
  invoice: string | null;
  amount: number;
  mode: PaymentMode;
  paid_on: string;
  period_from: string | null;
  period_to: string | null;
  student: StudentLite;
};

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
  const { branch, limits } = useBranch();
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
  const [pdfBusy, setPdfBusy] = useState(false);
  const balances = useStudentBalances(student?.id);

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

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!limits.writable) return setError(t("fees.err.LOCKED"));
    if (!student) return setError(t("fees.invalid.student"));
    const value = toAmount(amount);
    if (value <= 0) return setError(t("fees.invalid.amount"));
    if (!paidOn) return setError(t("fees.invalid.dates"));
    if ((from && !to) || (!from && to) || (from && to && to < from))
      return setError(t("fees.invalid.period"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase
      .from("payments")
      .insert({
        branch_id: branch.id,
        student_id: student.id,
        booking_id: bookingId || null,
        amount: value,
        mode,
        paid_on: paidOn,
        period_from: from || null,
        period_to: to || null,
      })
      .select("invoice_no")
      .single();
    setBusy(false);
    if (err) return setError(t(`fees.err.${bookingErrorCode(err)}`));
    setReceipt({
      invoice: (data as { invoice_no: string | null } | null)?.invoice_no ?? null,
      amount: value,
      mode,
      paid_on: paidOn,
      period_from: from || null,
      period_to: to || null,
      student,
    });
    await refresh();
  };

  const shareText = receipt
    ? t("fees.receiptMsg", {
        ...receiptVars({
          name: receipt.student.name,
          library: library.data ?? branch.name,
          amount: receipt.amount,
          mode: receipt.mode,
          date: formatDate(receipt.paid_on, i18n.language),
          invoice: receipt.invoice,
        }),
        interpolation: { escapeValue: false },
      })
    : "";

  const invoicePdf = async () => {
    if (!receipt) return;
    setPdfBusy(true);
    try {
      await downloadInvoicePdf(
        {
          invoiceNo: receipt.invoice,
          library: library.data || branch.name,
          branch: branch.name,
          branchAddress: branch.address,
          studentName: receipt.student.name,
          studentPhone: receipt.student.phone,
          amount: receipt.amount,
          mode: receipt.mode,
          paidOn: receipt.paid_on,
          periodFrom: receipt.period_from,
          periodTo: receipt.period_to,
        },
        { share: true },
      );
    } catch {
      toast.error(t("fees.pdfFailed"));
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        {receipt ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="text-primary mx-auto size-12" strokeWidth={1.75} aria-hidden />
            <DialogHeader className="text-center">
              <DialogTitle className="text-center">{t("fees.paidTitle")}</DialogTitle>
              <DialogDescription className="text-center">
                {t("fees.paidHelp", {
                  amount: formatINR(receipt.amount),
                  name: receipt.student.name,
                })}
              </DialogDescription>
            </DialogHeader>
            <p className="bg-muted rounded-xl px-4 py-3 text-lg font-bold tracking-wide">
              {t("fees.invoice")}: {receipt.invoice ?? "—"}
            </p>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-full rounded-full"
              disabled={pdfBusy}
              onClick={invoicePdf}
            >
              {pdfBusy ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <FileDown strokeWidth={1.75} aria-hidden />
              )}
              {t("fees.invoicePdf")}
            </Button>
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={() => onOpenChange(false)}
              >
                {t("fees.done")}
              </Button>
              <Button asChild className="min-h-11 rounded-full">
                <a
                  href={whatsappUrl(receipt.student.phone, shareText)}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle strokeWidth={1.75} aria-hidden />
                  {t("fees.shareWhatsapp")}
                </a>
              </Button>
            </DialogFooter>
          </div>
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
              <div className="grid grid-cols-2 gap-3">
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
          <div className="grid grid-cols-2 gap-4">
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
