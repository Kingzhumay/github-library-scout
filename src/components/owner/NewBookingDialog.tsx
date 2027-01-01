import { useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarClock, Loader2, PiggyBank, Settings2, Sun } from "lucide-react";
import { Link } from "@tanstack/react-router";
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
import { useActiveBookings, useSeats, useShifts } from "@/lib/branch-queries";
import {
  bookingErrorCode,
  bookingTotal,
  discountAmount,
  formatINR,
  halfDayMasks,
  slotMask,
  toAmount,
  toggleBit,
  type DiscountKind,
  type PaymentMode,
} from "@/lib/booking-helpers";
import { useLibraryName, type StudentLite } from "@/lib/booking-queries";
import { moveCredit, useStudentBookings } from "@/lib/credit-actions";
import { creditSources, overlappingActive, spreadCredit, totalCredit } from "@/lib/credit-helpers";
import {
  builtInPlans,
  endAfterDays,
  endAfterMonths,
  freeShiftBits,
  seatShiftHolders,
  trialFee,
  type FeePlan,
} from "@/lib/fee-plan-helpers";
import { useFeePlans } from "@/lib/fee-plan-queries";
import type { ReceiptInfo } from "@/lib/receipt-message";
import { bitsInMask, fullMask, hhmm, type ShiftBit } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { dialogClass } from "./BranchSettingsDialog";
import {
  Field,
  ModeToggle,
  StudentPicker,
  selectClass,
  useRefreshBookings,
} from "./BookingDialogs";
import { HelpTip } from "./HelpTip";
import { QuickShiftSetup } from "./QuickShiftSetup";
import { ReceiptPanel } from "./ReceiptPanel";
import { UpiQr } from "./UpiQr";
import { showSaveError } from "@/lib/save-guard";

const CUSTOM = "custom";

/**
 * Admission / new seat booking in one screen: student (or add new with photo),
 * plan, seat, shift, dates, fee and payment, then the receipt to send.
 */
export function BookingDialog({
  open,
  seatId,
  presetStudent,
  onOpenChange,
  onAddStudent,
}: {
  open: boolean;
  seatId?: string | undefined;
  presetStudent?: StudentLite | undefined;
  onOpenChange: (open: boolean) => void;
  /** Opens the student form; the new student comes back selected. */
  onAddStudent?: (() => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const { branch, limits, isOwner } = useBranch();
  const refresh = useRefreshBookings();
  const library = useLibraryName(branch?.org_id);
  const shifts = useShifts(branch?.id);
  const seats = useSeats(branch?.id);
  const active = useActiveBookings(open ? branch?.id : undefined);
  const feePlans = useFeePlans(open ? branch?.id : undefined);
  const today = todayIST();

  const [student, setStudent] = useState<StudentLite | null>(null);
  const [planId, setPlanId] = useState<string>("");
  const [trialDays, setTrialDays] = useState("3");
  const [seat, setSeat] = useState("");
  const [bits, setBits] = useState<ShiftBit[]>([]);
  const [start, setStart] = useState(today);
  const [customEnd, setCustomEnd] = useState(endAfterMonths(today, 1));
  const [fee, setFee] = useState("");
  const [locker, setLocker] = useState("");
  const [discount, setDiscount] = useState("");
  const [discountKind, setDiscountKind] = useState<DiscountKind>("rs");
  const [paidNow, setPaidNow] = useState("");
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [useCredit, setUseCredit] = useState(true);
  const [credit, setCredit] = useState("");
  const [adjustTrial, setAdjustTrial] = useState(true);
  const [confirmDup, setConfirmDup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptInfo | null>(null);

  const shiftList = shifts.data ?? [];
  const dayMask = shiftList.length ? fullMask(shiftList) : 1;
  const ownPlans = (feePlans.data?.rows ?? []).filter((p) => p.active);
  const plans: FeePlan[] = ownPlans.length
    ? ownPlans
    : branch
      ? builtInPlans(branch.id, branch.default_fee)
      : [];
  const plan = plans.find((p) => p.id === planId) ?? null;
  const isTrial = plan?.kind === "trial";

  const planLabel = (p: FeePlan) =>
    p.name ||
    (p.kind === "trial" ? t("admit.paidTrial") : t("admit.months", { months: p.months ?? 1 }));
  const planPrice = (p: FeePlan) =>
    p.kind === "trial"
      ? t("admit.perDay", { rate: formatINR(p.price) })
      : p.price > 0
        ? formatINR(p.price)
        : t("admit.setFee");

  const end = !plan
    ? customEnd
    : isTrial
      ? endAfterDays(start, Number(trialDays) || 1)
      : endAfterMonths(start, plan.months ?? 1);

  // ---- history: credit, trial adjustment, double booking ----
  const history = useStudentBookings(student?.id, open);
  const rows = useMemo(() => history.data ?? [], [history.data]);
  const sources = useMemo(
    () => (isOwner ? creditSources(rows, today) : []),
    [rows, isOwner, today],
  );
  const available = totalCredit(sources);
  // Paid trial still running: its money counts towards the new monthly fee.
  const trials = useMemo(
    () =>
      isOwner && !isTrial
        ? rows.filter((r) => r.kind === "trial" && r.status === "active" && Number(r.paid) > 0)
        : [],
    [rows, isOwner, isTrial],
  );
  const trialPaid = trials.reduce((s, r) => s + (Number(r.paid) || 0), 0);
  const adjusting = adjustTrial && trialPaid > 0;
  const dups = overlappingActive(rows, start, end).filter(
    (d) => !(adjusting && trials.some((x) => x.booking_id === d.booking_id)),
  );

  // ---- seat use for the chosen dates ----
  const bookingsNow = useMemo(
    () =>
      (active.data ?? []).filter((b) => !(adjusting && trials.some((x) => x.booking_id === b.id))),
    [active.data, adjusting, trials],
  );
  const holders = useMemo(
    () => (seat ? seatShiftHolders(seat, bookingsNow, start, end) : new Map<ShiftBit, string>()),
    [seat, bookingsNow, start, end],
  );
  const seatOptions = useMemo(
    () =>
      (seats.data ?? []).map((s) => {
        const h = seatShiftHolders(s.id, bookingsNow, start, end);
        const free = freeShiftBits(dayMask, h);
        return { ...s, free, full: free.length === 0 };
      }),
    [seats.data, bookingsNow, start, end, dayMask],
  );

  // Reset when opened.
  useEffect(() => {
    if (!open) return;
    setReceipt(null);
    setStudent(presetStudent ?? null);
    setSeat(seatId ?? "");
    setStart(todayIST());
    setCustomEnd(endAfterMonths(todayIST(), 1));
    setLocker("");
    setDiscount("");
    setDiscountKind("rs");
    setPaidNow("");
    setMode("cash");
    setTrialDays("3");
    setAdjustTrial(true);
    setConfirmDup(false);
    setError(null);
    setPlanId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seatId, presetStudent?.id]);

  // Pick the first plan once plans load.
  useEffect(() => {
    if (!open || planId || plans.length === 0) return;
    choosePlan(plans[0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plans.length, planId]);

  // Shifts follow the seat: preselect what is still free (fixes 2nd student on a
  // seat whose morning is taken), or the plan's own shifts when it has them.
  useEffect(() => {
    if (!open) return;
    const want = plan?.slot_mask ? bitsInMask(plan.slot_mask) : bitsInMask(dayMask);
    const free = seat ? freeShiftBits(dayMask, holders) : bitsInMask(dayMask);
    setBits(want.filter((b) => free.includes(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seat, planId, active.dataUpdatedAt, dayMask]);

  useEffect(() => {
    setUseCredit(true);
    setCredit(available > 0 ? String(available) : "");
    setConfirmDup(false);
  }, [student?.id, available]);

  useEffect(() => {
    if (isTrial && plan) setFee(String(trialFee(Number(trialDays) || 0, plan.price)));
  }, [isTrial, plan, trialDays]);

  function choosePlan(p: FeePlan | null) {
    setPlanId(p ? p.id : CUSTOM);
    if (!p) return;
    if (p.kind === "trial") {
      setTrialDays(String(p.days ?? 3));
      setFee(String(trialFee(p.days ?? 3, p.price)));
    } else {
      setFee(
        p.price > 0
          ? String(p.price)
          : branch?.default_fee != null
            ? String(branch.default_fee)
            : "",
      );
    }
    setLocker(p.locker_fee > 0 ? String(p.locker_fee) : "");
  }

  if (!branch) return null;

  const mask = shiftList.length ? slotMask(bits) : 1;
  const isFullDay = shiftList.length > 1 && mask === dayMask;
  const halves = halfDayMasks(shiftList);
  const halfIndex = halves ? halves.indexOf(mask) : -1;
  const discountRs = discountAmount(
    discountKind,
    toAmount(discount),
    toAmount(fee) + toAmount(locker),
  );
  const total = bookingTotal({
    fee: toAmount(fee),
    locker_fee: toAmount(locker),
    discount: discountRs,
  });
  const creditUsed =
    useCredit && available > 0 ? Math.min(toAmount(credit), available, Math.max(0, total)) : 0;
  const trialUsed = adjusting ? Math.min(trialPaid, Math.max(0, total - creditUsed)) : 0;
  const paid = toAmount(paidNow);
  const due = Math.max(0, total - paid - creditUsed - trialUsed);
  const shiftLabel = isFullDay
    ? t("admit.fullDay")
    : halfIndex >= 0
      ? t(halfIndex === 0 ? "admit.halfFirst" : "admit.halfSecond")
      : shiftList.length
        ? bitsInMask(mask)
            .map((b) => shiftList.find((s) => s.bit === b)?.name ?? "")
            .filter(Boolean)
            .join(" + ")
        : t("fees.fullDay");

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!limits.on.students) return setError(t("fees.err.LOCKED"));
    if (!student) return setError(t("fees.invalid.student"));
    if (mask === 0) return setError(t("fees.invalid.shift"));
    if (isFullDay && !seat) return setError(t("admit.fullDaySeat"));
    if (!start || !end || end < start) return setError(t("fees.invalid.dates"));
    if (discountKind === "pct" && toAmount(discount) > 100)
      return setError(t("admit.discountPctMax"));
    if (total < 0) return setError(t("fees.invalid.discount"));
    if (dups.length > 0 && !confirmDup) return setError(t("fees.dup.confirmFirst"));
    if (paid + creditUsed + trialUsed > total)
      return setError(t(creditUsed + trialUsed > 0 ? "fees.credit.tooMuch" : "fees.invalid.token"));
    // 8.8b: money taken now also writes a fee entry.
    if (paid > 0 && !limits.on.fees) return setError(t("fees.err.LOCKED"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("fees.err.FAILED"));
    setBusy(true);
    try {
      setError(null);

      // 1) A paid trial being converted ends first, so its seat/shift is free.
      const ended: string[] = [];
      if (trialUsed > 0) {
        for (const tr of trials) {
          const { error: err } = await supabase
            .from("bookings")
            .update({ status: "ended", end_date: tr.start_date > today ? tr.start_date : today })
            .eq("id", tr.booking_id);
          if (!err) ended.push(tr.booking_id);
        }
      }

      // 2) The booking itself.
      const { data, error: err } = await supabase
        .from("bookings")
        .insert({
          branch_id: branch.id,
          student_id: student.id,
          seat_id: seat || null,
          kind: isTrial ? "trial" : seat ? "regular" : "general",
          slot_mask: mask,
          start_date: start,
          end_date: end,
          fee: toAmount(fee),
          locker_fee: toAmount(locker),
          discount: discountRs,
          token_amount: paid,
        })
        .select("id")
        .single();
      if (err || !data) {
        // Put the trial back as it was.
        for (const id of ended) {
          const tr = trials.find((x) => x.booking_id === id);
          if (tr)
            await supabase
              .from("bookings")
              .update({ status: "active", end_date: tr.end_date })
              .eq("id", id);
        }
        setBusy(false);
        return setError(t(`fees.err.${bookingErrorCode(err)}`));
      }
      const newId = (data as { id: string }).id;

      // 3) Money paid now → a payment row (gets its invoice number).
      let invoice: string | null = null;
      if (paid > 0) {
        const { data: pay, error: payErr } = await supabase
          .from("payments")
          .insert({
            branch_id: branch.id,
            student_id: student.id,
            booking_id: newId,
            amount: paid,
            mode,
            paid_on: today,
            period_from: start,
            period_to: end,
          })
          .select("invoice_no")
          .single();
        if (payErr) toast.error(t("fees.tokenFailed"));
        else invoice = (pay as { invoice_no: string | null } | null)?.invoice_no ?? null;
      }

      // 4) Old money moves (never added twice): trial fee, then credit from old bookings.
      try {
        let moved = 0;
        let left = trialUsed;
        for (const tr of trials) {
          if (left <= 0 || !ended.includes(tr.booking_id)) continue;
          const take = Math.min(left, Number(tr.paid) || 0);
          left -= take;
          moved += await moveCredit(supabase, {
            fromBookingId: tr.booking_id,
            toBookingId: newId,
            amount: take,
            periodFrom: start,
            periodTo: end,
          });
        }
        for (const part of creditUsed > 0 ? spreadCredit(sources, creditUsed) : []) {
          moved += await moveCredit(supabase, {
            fromBookingId: part.booking_id,
            toBookingId: newId,
            amount: part.take,
            periodFrom: start,
            periodTo: end,
          });
        }
        if (moved > 0) toast.success(t("fees.credit.moved", { amount: formatINR(moved) }));
      } catch {
        toast.error(t("fees.credit.moveFailed"));
      }

      await refresh();
      setBusy(false);
      toast.success(t("fees.booked"));
      if (paid > 0) {
        setReceipt({
          invoice,
          amount: paid,
          mode,
          paid_on: today,
          period_from: start,
          period_to: end,
          student,
          seat: seat
            ? (seats.data?.find((s) => s.id === seat)?.seat_no ?? null)
            : t("fees.general"),
          shift: shiftLabel,
          plan: plan ? planLabel(plan) : null,
          lockerFee: toAmount(locker),
          discount: discountRs,
          totalFee: total,
          balanceDue: due,
        });
      } else onOpenChange(false);
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  const money = (
    id: string,
    label: string,
    value: string,
    set: (v: string) => void,
    readOnly = false,
  ) => (
    <Field id={id} label={label}>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        value={value}
        readOnly={readOnly}
        onChange={(e) => set(e.target.value)}
        className="min-h-11"
      />
    </Field>
  );

  const tile = (on: boolean, disabled = false) =>
    cn(
      "flex min-h-14 flex-col items-start justify-center rounded-2xl border px-3 py-2 text-left text-sm transition-colors",
      on ? "border-primary bg-primary/10 ring-primary ring-1" : "bg-card hover:bg-accent",
      disabled && "cursor-not-allowed opacity-50 hover:bg-card",
    );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        {receipt ? (
          <ReceiptPanel
            receipt={receipt}
            library={library.data || branch.name}
            branch={{ name: branch.name, address: branch.address ?? null }}
            onDone={() => onOpenChange(false)}
            title={t("admit.doneTitle")}
          />
        ) : (
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("admit.title")}</DialogTitle>
              <DialogDescription>{t("admit.subtitle")}</DialogDescription>
            </DialogHeader>

            {/* 1. Student */}
            <div className="space-y-1.5">
              <Label htmlFor="pick-student">{t("admit.step.student")}</Label>
              <StudentPicker
                branchId={branch.id}
                value={student}
                onChange={setStudent}
                onAddNew={onAddStudent}
              />
            </div>

            {student && dups.length > 0 && (
              <div
                role="alert"
                className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm"
              >
                <p className="flex items-start gap-2 font-semibold">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                  {t("fees.dup.title", { name: student.name })}
                </p>
                <ul className="text-muted-foreground space-y-0.5 text-xs">
                  {dups.map((d) => (
                    <li key={d.booking_id}>
                      {d.seat_id
                        ? t("seats.seatTitle", {
                            seat: seats.data?.find((x) => x.id === d.seat_id)?.seat_no ?? "",
                          })
                        : t("fees.general")}{" "}
                      · {formatDate(d.start_date, i18n.language)} –{" "}
                      {formatDate(d.end_date, i18n.language)}
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground text-xs">{t("fees.dup.help")}</p>
                <label className="flex min-h-11 items-center gap-3 font-medium">
                  <input
                    type="checkbox"
                    className="accent-primary size-5"
                    checked={confirmDup}
                    onChange={(e) => setConfirmDup(e.target.checked)}
                  />
                  {t("fees.dup.confirm")}
                </label>
              </div>
            )}

            {/* 2. Plan */}
            <fieldset className="space-y-2">
              <legend className="flex w-full items-center justify-between gap-2 text-sm font-medium">
                <span className="flex items-center gap-1">
                  {t("admit.step.plan")}
                  <HelpTip text={t("admit.planHelp")} />
                </span>
                {isOwner && (
                  <Link
                    to="/app/plans"
                    onClick={() => onOpenChange(false)}
                    className="text-primary flex min-h-11 items-center gap-1 text-xs font-semibold"
                  >
                    <Settings2 className="size-4" strokeWidth={1.75} aria-hidden />
                    {t("admit.managePlans")}
                  </Link>
                )}
              </legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={planId === p.id}
                    className={tile(planId === p.id)}
                    onClick={() => choosePlan(p)}
                  >
                    <span className="font-semibold">{planLabel(p)}</span>
                    <span className="text-muted-foreground text-xs">{planPrice(p)}</span>
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={planId === CUSTOM}
                  className={tile(planId === CUSTOM)}
                  onClick={() => choosePlan(null)}
                >
                  <span className="flex items-center gap-1 font-semibold">
                    <CalendarClock className="size-4" strokeWidth={1.75} aria-hidden />
                    {t("admit.custom")}
                  </span>
                  <span className="text-muted-foreground text-xs">{t("admit.customHint")}</span>
                </button>
              </div>
              {isTrial && (
                <div className="grid grid-cols-2 gap-3">
                  <Field id="bk-trial-days" label={t("admit.trialDays")}>
                    <Input
                      id="bk-trial-days"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={60}
                      value={trialDays}
                      onChange={(e) => setTrialDays(e.target.value)}
                      className="min-h-11"
                    />
                  </Field>
                  <p className="text-muted-foreground self-end pb-3 text-xs">
                    {t("admit.trialCalc", {
                      days: Number(trialDays) || 0,
                      rate: formatINR(plan?.price ?? 0),
                      fee: formatINR(toAmount(fee)),
                    })}
                  </p>
                </div>
              )}
            </fieldset>

            {/* 3. Seat */}
            <Field id="bk-seat" label={t("admit.step.seat")}>
              <select
                id="bk-seat"
                value={seat}
                onChange={(e) => setSeat(e.target.value)}
                className={selectClass}
              >
                <option value="">{t("admit.generalSeat")}</option>
                {seatOptions.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.full && s.id !== seat}>
                    {t("seats.seatTitle", { seat: s.seat_no })} ·{" "}
                    {s.full
                      ? t("admit.seatFull")
                      : s.free.length === bitsInMask(dayMask).length
                        ? t("admit.seatFree")
                        : t("admit.seatFreeFor", {
                            shifts: s.free
                              .map((b) => shiftList.find((x) => x.bit === b)?.name ?? "")
                              .join(", "),
                          })}
                  </option>
                ))}
              </select>
            </Field>

            {/* 4. Shift */}
            <div className="space-y-2">
              <span className="flex items-center gap-1 text-sm font-medium">
                {t("admit.step.shift")}
                <HelpTip text={t("admit.shiftHelp")} />
              </span>
              {shiftList.length ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {shiftList.length > 1 && (
                    <button
                      type="button"
                      aria-pressed={isFullDay}
                      disabled={holders.size > 0}
                      className={tile(isFullDay, holders.size > 0)}
                      onClick={() => setBits(bitsInMask(dayMask))}
                    >
                      <span className="flex items-center gap-1 font-semibold">
                        <Sun className="size-4" strokeWidth={1.75} aria-hidden />
                        {t("admit.fullDay")}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {holders.size > 0 ? t("admit.partlyTaken") : t("admit.reserved")}
                      </span>
                    </button>
                  )}
                  {halves?.map((hm, i) => {
                    const taken = bitsInMask(hm).some((b) => holders.has(b));
                    const names = bitsInMask(hm)
                      .map((b) => shiftList.find((x) => x.bit === b))
                      .filter((x): x is NonNullable<typeof x> => !!x)
                      .sort((a, b) => a.start_time.localeCompare(b.start_time));
                    const from = names[0];
                    const to = names[names.length - 1];
                    return (
                      <button
                        key={`half-${i}`}
                        type="button"
                        aria-pressed={halfIndex === i}
                        disabled={taken}
                        className={tile(halfIndex === i, taken)}
                        onClick={() => setBits(bitsInMask(hm))}
                      >
                        <span className="font-semibold">
                          {t(i === 0 ? "admit.halfFirst" : "admit.halfSecond")}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {taken
                            ? t("admit.partlyTaken")
                            : from && to
                              ? `${hhmm(from.start_time)}–${hhmm(to.end_time)}`
                              : ""}
                        </span>
                      </button>
                    );
                  })}
                  {shiftList.map((s) => {
                    const by = holders.get(s.bit);
                    const on = bits.includes(s.bit) && !isFullDay && halfIndex < 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={bits.includes(s.bit)}
                        disabled={!!by}
                        className={tile(on, !!by)}
                        onClick={() =>
                          setBits((b) =>
                            isFullDay || halfIndex >= 0 ? [s.bit] : toggleBit(b, s.bit),
                          )
                        }
                      >
                        <span className="font-semibold">{s.name}</span>
                        <span className="text-muted-foreground text-xs">
                          {by
                            ? t("admit.takenBy", { name: by })
                            : `${hhmm(s.start_time)}–${hhmm(s.end_time)}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : shifts.isLoading ? (
                <p className="text-muted-foreground text-sm">{t("fees.fullDay")}</p>
              ) : (
                <QuickShiftSetup
                  branchId={branch.id}
                  isOwner={isOwner}
                  writable={limits.on.setup}
                />
              )}
              {isFullDay && !seat && (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  {t("admit.fullDaySeat")}
                </p>
              )}
            </div>

            {/* 5. Dates */}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="bk-start" label={t("fees.start")}>
                <Input
                  id="bk-start"
                  type="date"
                  value={start}
                  onChange={(e) => {
                    setStart(e.target.value);
                    if (e.target.value && !plan) setCustomEnd(endAfterMonths(e.target.value, 1));
                  }}
                  className="min-h-11"
                />
              </Field>
              <Field id="bk-end" label={t("fees.end")}>
                <Input
                  id="bk-end"
                  type="date"
                  value={end}
                  readOnly={!!plan}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className={cn("min-h-11", plan && "bg-muted")}
                />
              </Field>
            </div>
            {plan && (
              <p className="text-muted-foreground -mt-3 text-xs">
                {t("admit.endAuto")}{" "}
                <button
                  type="button"
                  className="text-primary font-semibold"
                  onClick={() => {
                    setCustomEnd(end);
                    setPlanId(CUSTOM);
                  }}
                >
                  {t("admit.changeDates")}
                </button>
              </p>
            )}

            {/* Paid trial → adjusted in this fee */}
            {student && trialPaid > 0 && (
              <div className="space-y-2 rounded-2xl border border-sky-500/40 bg-sky-500/10 p-4 text-sm">
                <p className="font-semibold">
                  {t("admit.trialAdjustTitle", { amount: formatINR(trialPaid) })}
                </p>
                <p className="text-muted-foreground text-xs">{t("admit.trialAdjustHelp")}</p>
                <label className="flex min-h-11 items-center gap-3 font-medium">
                  <input
                    type="checkbox"
                    className="accent-primary size-5"
                    checked={adjustTrial}
                    onChange={(e) => setAdjustTrial(e.target.checked)}
                  />
                  {t("admit.trialAdjust")}
                </label>
              </div>
            )}

            {student && available > 0 && (
              <div className="space-y-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
                <p className="flex items-start gap-2 font-semibold">
                  <PiggyBank className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                  {t("fees.credit.title", { amount: formatINR(available) })}
                </p>
                <p className="text-muted-foreground text-xs">{t("fees.credit.help")}</p>
                <label className="flex min-h-11 items-center gap-3 font-medium">
                  <input
                    type="checkbox"
                    className="accent-primary size-5"
                    checked={useCredit}
                    onChange={(e) => setUseCredit(e.target.checked)}
                  />
                  {t("fees.credit.use")}
                </label>
                {useCredit && (
                  <Field id="bk-credit" label={t("fees.credit.amount")}>
                    <Input
                      id="bk-credit"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      max={available}
                      value={credit}
                      onChange={(e) => setCredit(e.target.value)}
                      className="bg-background min-h-11"
                    />
                  </Field>
                )}
              </div>
            )}

            {/* 6. Fee & payment */}
            <div className="grid grid-cols-2 gap-4">
              {money("bk-fee", t("fees.fee"), fee, setFee)}
              {money("bk-locker", t("fees.locker"), locker, setLocker)}
              <Field
                id="bk-discount"
                label={discountKind === "pct" ? t("admit.discountPct") : t("fees.discount")}
              >
                <div className="flex gap-2">
                  <Input
                    id="bk-discount"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={discountKind === "pct" ? 100 : undefined}
                    value={discount}
                    onChange={(e) => setDiscount(e.target.value)}
                    className="min-h-11 min-w-0 flex-1"
                  />
                  <div
                    role="group"
                    aria-label={t("admit.discountType")}
                    className="bg-muted flex shrink-0 rounded-full p-1"
                  >
                    {(["rs", "pct"] as const).map((k) => (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={discountKind === k}
                        onClick={() => setDiscountKind(k)}
                        className={cn(
                          "min-h-9 min-w-9 rounded-full px-2 text-sm font-semibold",
                          discountKind === k ? "bg-background shadow-sm" : "text-muted-foreground",
                        )}
                      >
                        {k === "rs" ? "₹" : "%"}
                      </button>
                    ))}
                  </div>
                </div>
                {discountKind === "pct" && discountRs > 0 && (
                  <span className="text-muted-foreground mt-1 block text-xs">
                    {t("admit.discountIs", { amount: formatINR(discountRs) })}
                  </span>
                )}
              </Field>
              {money("bk-paid", t("admit.paidNow"), paidNow, setPaidNow)}
            </div>
            {due > 0 && (
              <Button
                type="button"
                variant="outline"
                className="-mt-2 min-h-11 w-full rounded-full"
                onClick={() => setPaidNow(String(Math.max(0, total - creditUsed - trialUsed)))}
              >
                {t("admit.payFull", {
                  amount: formatINR(Math.max(0, total - creditUsed - trialUsed)),
                })}
              </Button>
            )}
            {paid > 0 && <ModeToggle value={mode} onChange={setMode} />}
            {paid > 0 &&
              mode === "upi" &&
              (branch.upi_id || branch.upi_qr ? (
                <UpiQr
                  upiId={branch.upi_id}
                  qr={branch.upi_qr}
                  payee={library.data || branch.name}
                  amount={paid}
                  note={student?.name}
                />
              ) : (
                <p className="text-muted-foreground text-xs">{t("admit.noUpi")}</p>
              ))}
            <p className="bg-muted rounded-xl px-4 py-3 text-sm">
              {t("fees.totalLine", { total: formatINR(total), due: formatINR(due) })}
              {creditUsed > 0 && (
                <span className="mt-1 block text-xs text-emerald-700 dark:text-emerald-400">
                  {t("fees.credit.line", { amount: formatINR(creditUsed) })}
                </span>
              )}
              {trialUsed > 0 && (
                <span className="mt-1 block text-xs text-sky-700 dark:text-sky-400">
                  {t("admit.trialLine", { amount: formatINR(trialUsed) })}
                </span>
              )}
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
                {paid > 0 ? t("admit.saveAndReceipt") : t("fees.bookSave")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
