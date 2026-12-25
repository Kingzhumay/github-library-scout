import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  CalendarPlus,
  LogOut,
  Loader2,
  Snowflake,
  Square,
  Trash2,
  UserPlus,
  Wallet,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatDate } from "@/lib/admin-data";
import { syncTotalSeats } from "@/lib/branch-queries";
import {
  bitsInMask,
  bulkSeatNos,
  daysLeft,
  hhmm,
  seatsForMove,
  setupErrorCode,
  type BookingRow,
  type SeatRow,
  type SeatState,
  type ShiftRow,
} from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { dialogClass } from "./BranchSettingsDialog";
import { bookingErrorCode } from "@/lib/booking-helpers";
import { selectClass, useOwnerActions } from "./BookingDialogs";
import { ViewableAvatar } from "./StudentAvatar";

const MAX_BULK = 500;

export function AddSeatsDialog({
  open,
  onOpenChange,
  branchId,
  seats,
  maxSeats,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  branchId: string;
  seats: SeatRow[];
  maxSeats: number | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"single" | "bulk">("bulk");
  const [seatNo, setSeatNo] = useState("");
  const [prefix, setPrefix] = useState("");
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setSeatNo("");
    }
  }, [open]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    let nos: string[];
    if (mode === "single") {
      const no = seatNo.trim();
      if (!no) return setError(t("seats.errSeatNo"));
      if (seats.some((s) => s.seat_no.toLowerCase() === no.toLowerCase()))
        return setError(t("setup.err.DUPLICATE"));
      nos = [no];
    } else {
      const a = Number(from);
      const b = Number(to);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < a)
        return setError(t("seats.errRange"));
      if (b - a + 1 > MAX_BULK) return setError(t("seats.errTooMany", { max: MAX_BULK }));
      nos = bulkSeatNos(
        prefix,
        a,
        b,
        seats.map((s) => s.seat_no),
      );
      if (nos.length === 0) return setError(t("seats.allExist"));
    }
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    setError(null);
    let added = 0;
    let failure: string | null = null;
    // Insert in small batches so the plan-limit trigger stops cleanly at the limit.
    for (let i = 0; i < nos.length; i += 50) {
      const chunk = nos.slice(i, i + 50).map((seat_no) => ({ branch_id: branchId, seat_no }));
      const { error: err } = await supabase.from("seats").insert(chunk);
      if (err) {
        failure = setupErrorCode(err);
        break;
      }
      added += chunk.length;
    }
    try {
      await syncTotalSeats(branchId);
    } catch {
      // total_seats refreshes on the next change; the seats themselves are saved.
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["seats", branchId] }),
      queryClient.invalidateQueries({ queryKey: ["branches"] }),
    ]);
    setBusy(false);
    if (added > 0) toast(t("seats.added", { count: added }));
    if (failure) return setError(t(`setup.err.${failure}`));
    onOpenChange(false);
  };

  const tab = (m: "single" | "bulk", label: string) => (
    <Button
      type="button"
      variant={mode === m ? "default" : "outline"}
      aria-pressed={mode === m}
      className="min-h-11 flex-1 rounded-full"
      onClick={() => {
        setMode(m);
        setError(null);
      }}
    >
      {t(label)}
    </Button>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("seats.addTitle")}</DialogTitle>
            <DialogDescription>
              {maxSeats != null ? t("seats.limitInfo", { max: maxSeats }) : t("seats.addHelp")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            {tab("bulk", "seats.bulk")}
            {tab("single", "seats.single")}
          </div>
          {mode === "single" ? (
            <div className="grid gap-2">
              <label htmlFor="seat-no" className="text-sm font-medium">
                {t("seats.seatNo")}
              </label>
              <Input
                id="seat-no"
                maxLength={20}
                placeholder="A1"
                value={seatNo}
                onChange={(e) => setSeatNo(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </div>
          ) : (
            <>
              <div className="grid gap-2">
                <label htmlFor="seat-prefix" className="text-sm font-medium">
                  {t("seats.prefix")}
                </label>
                <Input
                  id="seat-prefix"
                  maxLength={10}
                  placeholder={t("seats.prefixPlaceholder")}
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                  className="min-h-11 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <label htmlFor="seat-from" className="text-sm font-medium">
                    {t("seats.from")}
                  </label>
                  <Input
                    id="seat-from"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    className="min-h-11 rounded-xl"
                  />
                </div>
                <div className="grid gap-2">
                  <label htmlFor="seat-to" className="text-sm font-medium">
                    {t("seats.to")}
                  </label>
                  <Input
                    id="seat-to"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    placeholder="50"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    className="min-h-11 rounded-xl"
                  />
                </div>
              </div>
              <p className="text-muted-foreground text-xs">{t("seats.bulkHelp")}</p>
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
              onClick={() => onOpenChange(false)}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("seats.addSave")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SeatDetailsDialog({
  seat,
  state,
  shifts,
  today,
  canEdit,
  branchId,
  seats = [],
  bookings = [],
  photos,
  onClose,
}: {
  seat: SeatRow | null;
  state: SeatState | null;
  shifts: ShiftRow[];
  today: string;
  canEdit: boolean;
  branchId: string;
  seats?: SeatRow[];
  bookings?: BookingRow[];
  photos?: Record<string, string> | undefined;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const owner = useOwnerActions();
  const booked = state?.kind === "booked";
  const [moving, setMoving] = useState<BookingRow | null>(null);
  const [target, setTarget] = useState("");
  const [moveError, setMoveError] = useState<string | null>(null);

  useEffect(() => {
    setMoving(null);
    setTarget("");
    setMoveError(null);
  }, [seat?.id]);

  const moveOptions = moving ? seatsForMove(seats, bookings, moving) : [];

  const startMove = (b: BookingRow) => {
    setMoving(b);
    setMoveError(null);
    setTarget(seatsForMove(seats, bookings, b)[0]?.id ?? "");
  };

  const saveMove = async () => {
    if (!moving || !target) return setMoveError(t("seats.move.pick"));
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    setMoveError(null);
    const { error } = await supabase
      .from("bookings")
      .update({ seat_id: target })
      .eq("id", moving.id);
    setBusy(false);
    if (error) return setMoveError(t(`fees.err.${bookingErrorCode(error)}`));
    const to = seats.find((s) => s.id === target)?.seat_no ?? "";
    toast.success(t("seats.move.done", { name: moving.student?.name ?? "", seat: to }));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["bookings"] }),
      queryClient.invalidateQueries({ queryKey: ["dues"] }),
    ]);
    onClose();
  };

  const changeStatus = async (id: string, status: "ended" | "left", name: string) => {
    const key = status === "left" ? "fees.leftConfirm" : "fees.endConfirm";
    if (!window.confirm(t(key, { name }))) return;
    setBusy(true);
    const ok = await owner.setBookingStatus(id, status);
    setBusy(false);
    if (ok) onClose();
  };

  const shiftText = (mask: number) => {
    const names = bitsInMask(mask).map((b) => {
      const s = shifts.find((x) => x.bit === b);
      return s
        ? `${s.name} ${hhmm(s.start_time)}–${hhmm(s.end_time)}`
        : t("shifts.slot", { bit: b });
    });
    return names.join(", ");
  };

  const remove = async () => {
    if (!seat || !window.confirm(t("seats.deleteConfirm", { seat: seat.seat_no }))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      const { count, error } = await supabase
        .from("bookings")
        .select("id", { count: "exact", head: true })
        .eq("seat_id", seat.id)
        .eq("status", "active");
      if (error) throw error;
      if ((count ?? 0) > 0) {
        toast(t("seats.inUse"));
        return;
      }
      const { error: delErr } = await supabase.from("seats").delete().eq("id", seat.id);
      if (delErr) throw delErr;
      await syncTotalSeats(branchId).catch(() => {});
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["seats", branchId] }),
        queryClient.invalidateQueries({ queryKey: ["branches"] }),
      ]);
      toast(t("seats.deleted"));
      onClose();
    } catch (err) {
      const code = setupErrorCode(err);
      toast(code === "IN_USE" ? t("seats.hasHistory") : t(`setup.err.${code}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!seat} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("seats.seatTitle", { seat: seat?.seat_no ?? "" })}</DialogTitle>
          <DialogDescription>{booked ? t("seats.booked") : t("seats.vacant")}</DialogDescription>
        </DialogHeader>
        {state?.kind === "booked" ? (
          <ul className="grid gap-3">
            {state.bookings.map((b) => (
              <li key={b.id} className="bg-muted grid gap-1 rounded-xl p-4">
                <div className="flex items-center gap-3">
                  <ViewableAvatar
                    name={b.student?.name ?? ""}
                    url={b.student_id ? photos?.[b.student_id] : null}
                    student={
                      b.student_id && b.student
                        ? {
                            id: b.student_id,
                            thumb_path: b.student.thumb_path ?? null,
                            photo_path: b.student.photo_path ?? null,
                          }
                        : null
                    }
                    className="size-12"
                  />
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{b.student?.name ?? "—"}</p>
                    <p className="text-muted-foreground text-sm">{shiftText(b.slot_mask)}</p>
                  </div>
                </div>
                <p className="mt-1 text-sm">
                  {t("seats.until", { date: formatDate(b.end_date, i18n.language) })} ·{" "}
                  {t("seats.daysLeft", { days: daysLeft(b.end_date, today) })}
                </p>
                {canEdit && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <Button
                      size="sm"
                      className="min-h-11 rounded-full"
                      disabled={busy || !b.student_id}
                      onClick={() => {
                        onClose();
                        owner.openPayment({
                          student: {
                            id: b.student_id!,
                            name: b.student?.name ?? "",
                            phone: b.student?.phone ?? null,
                          },
                          bookingId: b.id,
                        });
                      }}
                    >
                      <Wallet strokeWidth={1.75} aria-hidden />
                      {t("actions.collectFee")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 rounded-full"
                      disabled={busy}
                      onClick={() => startMove(b)}
                    >
                      <ArrowRightLeft strokeWidth={1.75} aria-hidden />
                      {t("seats.move.button")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 rounded-full"
                      disabled={busy}
                      onClick={() => {
                        onClose();
                        owner.openFreeze({
                          bookingId: b.id,
                          label: `${b.student?.name ?? ""} · ${seat?.seat_no ?? ""}`,
                        });
                      }}
                    >
                      <Snowflake strokeWidth={1.75} aria-hidden />
                      {t("fees.freeze")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-11 rounded-full"
                      disabled={busy}
                      onClick={() => changeStatus(b.id, "ended", b.student?.name ?? "")}
                    >
                      <Square strokeWidth={1.75} aria-hidden />
                      {t("fees.endBooking")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive min-h-11 rounded-full"
                      disabled={busy}
                      onClick={() => {
                        onClose();
                        owner.openLeave({ bookingId: b.id, name: b.student?.name ?? "" });
                      }}
                    >
                      <LogOut strokeWidth={1.75} aria-hidden />
                      {t("fees.markLeft")}
                    </Button>
                  </div>
                )}
                {moving?.id === b.id && (
                  <div className="bg-background mt-3 grid gap-2 rounded-xl p-3">
                    <label htmlFor={`move-${b.id}`} className="text-sm font-semibold">
                      {t("seats.move.title")}
                    </label>
                    {moveOptions.length === 0 ? (
                      <p className="text-muted-foreground text-sm">{t("seats.move.none")}</p>
                    ) : (
                      <select
                        id={`move-${b.id}`}
                        value={target}
                        onChange={(e) => setTarget(e.target.value)}
                        className={selectClass}
                      >
                        {moveOptions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {t("seats.seatTitle", { seat: s.seat_no })}
                          </option>
                        ))}
                      </select>
                    )}
                    <p className="text-muted-foreground text-xs">{t("seats.move.help")}</p>
                    {moveError && (
                      <p role="alert" className="text-destructive text-sm">
                        {moveError}
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-11 rounded-full"
                        disabled={busy}
                        onClick={() => setMoving(null)}
                      >
                        {t("libraries.cancel")}
                      </Button>
                      <Button
                        size="sm"
                        className="min-h-11 rounded-full"
                        disabled={busy || moveOptions.length === 0}
                        onClick={saveMove}
                      >
                        {busy && <Loader2 className="animate-spin" aria-hidden />}
                        {t("seats.move.save")}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
            {canEdit && (
              <li>
                <Button
                  variant="outline"
                  className="min-h-11 w-full rounded-full"
                  disabled={busy}
                  onClick={() => {
                    const id = seat?.id;
                    onClose();
                    owner.openBooking(id);
                  }}
                >
                  <UserPlus strokeWidth={1.75} aria-hidden />
                  {t("seats.addAnother")}
                </Button>
                <p className="text-muted-foreground mt-1.5 text-center text-xs">
                  {t("seats.addAnotherHelp")}
                </p>
              </li>
            )}
          </ul>
        ) : (
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            disabled={!canEdit}
            onClick={() => {
              const id = seat?.id;
              onClose();
              owner.openBooking(id);
            }}
          >
            <CalendarPlus strokeWidth={1.75} aria-hidden />
            {t("actions.newBooking")}
          </Button>
        )}
        {canEdit && !booked && (
          <DialogFooter>
            <Button
              variant="ghost"
              className="text-destructive min-h-11 rounded-full"
              disabled={busy}
              onClick={remove}
            >
              {busy ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Trash2 strokeWidth={1.75} aria-hidden />
              )}
              {t("seats.delete")}
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
