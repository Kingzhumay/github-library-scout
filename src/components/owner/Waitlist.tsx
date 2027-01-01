import { useQueryClient } from "@tanstack/react-query";
import {
  Armchair,
  Check,
  Hourglass,
  Loader2,
  MessageCircle,
  Plus,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/owner/BookingDialogs";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { useSeats, useShifts } from "@/lib/branch-queries";
import { whatsappUrl } from "@/lib/booking-helpers";
import { useLibraryName } from "@/lib/booking-queries";
import { useRunningBookings } from "@/lib/home-queries";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import {
  bookedMasks,
  freeSeatsFor,
  seatListLabel,
  waitlistMessage,
  type WaitRow,
} from "@/lib/waitlist-helpers";
import { OPEN_WAITLIST, openWaitlist, useWaitlist } from "@/lib/waitlist-queries";
import { showSaveError } from "@/lib/save-guard";

/** Shared data: who waits, and which seats are free for each of them right now. */
function useWaitData(enabled = true) {
  const { branch, limits } = useBranch();
  const on = enabled && limits.waitlist;
  const list = useWaitlist(branch?.id, on);
  const seats = useSeats(on ? branch?.id : undefined);
  const shifts = useShifts(on ? branch?.id : undefined);
  const running = useRunningBookings(on ? branch?.id : undefined);
  const allBits = (shifts.data ?? []).reduce((m, s) => m | s.bit, 0);
  const booked = useMemo(() => bookedMasks(running.data ?? []), [running.data]);
  const freeFor = (mask: number | null) => freeSeatsFor(seats.data ?? [], booked, mask, allBits);
  return { list, shifts: shifts.data ?? [], freeFor, ready: !!seats.data && !!running.data };
}

/** Home / Seats card: "2 seats free · 3 people waiting" → opens the list. */
export function WaitlistNudge({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const { limits } = useBranch();
  const w = useWaitData();
  if (!limits.waitlist) return null;
  const rows = w.list.data ?? [];
  const free = w.ready ? w.freeFor(null).length : 0;
  const match = w.ready ? rows.filter((r) => w.freeFor(r.shift_mask).length > 0).length : 0;
  if (compact)
    return (
      <Button
        type="button"
        variant="outline"
        className="min-h-11 rounded-full px-4"
        onClick={openWaitlist}
      >
        <Hourglass strokeWidth={1.75} aria-hidden />
        {t("sa27.wait.button", { count: rows.length })}
      </Button>
    );
  if (!rows.length) return null;
  return (
    <button
      type="button"
      onClick={openWaitlist}
      className={cn(
        "shadow-soft flex min-h-16 w-full items-center gap-3 rounded-[20px] px-4 py-3 text-left",
        match ? "bg-emerald-500/12 ring-1 ring-emerald-500/40" : "bg-card",
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full",
          match ? "bg-emerald-500 text-white" : "bg-primary/10 text-primary",
        )}
      >
        {match ? (
          <Armchair className="size-5" aria-hidden />
        ) : (
          <Hourglass className="size-5" aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">
          {match ? t("sa27.wait.nudgeFree", { count: free }) : t("sa27.wait.title")}
        </span>
        <span className="text-muted-foreground block text-xs">
          {match
            ? t("sa27.wait.nudgeMatch", { count: match })
            : t("sa27.wait.nudgeWaiting", { count: rows.length })}
        </span>
      </span>
    </button>
  );
}

/** Mounted once in the owner shell; opens on openWaitlist(). */
export function WaitlistHost() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { branch, limits, perms } = useBranch();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const w = useWaitData(open);
  const library = useLibraryName(branch?.org_id);

  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN_WAITLIST, on);
    return () => window.removeEventListener(OPEN_WAITLIST, on);
  }, []);

  if (!branch || !limits.waitlist) return null;
  const canEdit = limits.on.students && perms.can_add_students;
  const rows = w.list.data ?? [];
  const libName = library.data || branch.name;
  const shiftNames = (mask: number | null) =>
    mask
      ? w.shifts
          .filter((s) => (mask & s.bit) !== 0)
          .map((s) => s.name)
          .join(", ")
      : t("sa27.wait.anyShift");

  const setStatus = async (r: WaitRow, status: WaitRow["status"]) => {
    const supabase = getSupabase();
    if (!supabase) return;
    setBusyId(r.id);
    const { error } = await supabase.from("waitlist").update({ status }).eq("id", r.id);
    setBusyId(null);
    if (error) return void toast.error(t("sa27.wait.saveFailed"));
    if (status !== "notified") toast(t(`sa27.wait.done.${status}`, { name: r.name }));
    await qc.invalidateQueries({ queryKey: ["waitlist", branch.id] });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("sa27.wait.title")}</DialogTitle>
          <DialogDescription>{t("sa27.wait.help")}</DialogDescription>
        </DialogHeader>
        {adding ? (
          <AddForm branchId={branch.id} shifts={w.shifts} onDone={() => setAdding(false)} />
        ) : (
          canEdit && (
            <Button className="min-h-11 rounded-full" onClick={() => setAdding(true)}>
              <Plus strokeWidth={1.75} aria-hidden />
              {t("sa27.wait.add")}
            </Button>
          )
        )}
        {w.list.isLoading ? (
          <Skeleton className="h-32 rounded-2xl" />
        ) : w.list.isError ? (
          <p className="text-destructive text-sm">{t("sa27.wait.loadError")}</p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">{t("sa27.wait.empty")}</p>
        ) : (
          <ul className="divide-border divide-y">
            {rows.map((r) => {
              const free = w.ready ? w.freeFor(r.shift_mask) : [];
              const seats = seatListLabel(free);
              const busy = busyId === r.id;
              return (
                <li key={r.id} className="space-y-2 py-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">
                        {r.name}
                        {r.status === "notified" && (
                          <span className="ml-2 rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                            <Check className="inline size-3" aria-hidden />{" "}
                            {t("sa27.wait.notified")}
                          </span>
                        )}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {shiftNames(r.shift_mask)} ·{" "}
                        {t("sa27.wait.since", {
                          date: formatDate(r.created_at.slice(0, 10), i18n.language),
                        })}
                        {r.phone ? ` · ${r.phone}` : ""}
                      </p>
                      {r.note && <p className="text-muted-foreground text-xs italic">{r.note}</p>}
                      <p
                        className={cn(
                          "mt-1 text-xs font-semibold",
                          free.length
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground",
                        )}
                      >
                        {free.length
                          ? t("sa27.wait.freeSeats", { count: free.length, seats })
                          : t("sa27.wait.noFree")}
                      </p>
                    </div>
                    {r.phone && free.length > 0 && (
                      <a
                        href={whatsappUrl(
                          r.phone,
                          waitlistMessage(
                            {
                              name: r.name,
                              library: libName,
                              seats,
                              shifts: r.shift_mask ? shiftNames(r.shift_mask) : "",
                            },
                            i18n.language,
                          ),
                        )}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() =>
                          canEdit && r.status === "waiting" && void setStatus(r, "notified")
                        }
                        aria-label={t("sa27.wait.send")}
                        className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C4A] dark:text-[#4ADE80]"
                      >
                        <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                      </a>
                    )}
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-10 flex-1 rounded-full"
                        disabled={busy}
                        onClick={() => setStatus(r, "joined")}
                      >
                        {busy ? (
                          <Loader2 className="animate-spin" aria-hidden />
                        ) : (
                          <UserCheck aria-hidden />
                        )}
                        {t("sa27.wait.joined")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive min-h-10 rounded-full"
                        disabled={busy}
                        onClick={() => setStatus(r, "removed")}
                        aria-label={t("sa27.wait.remove")}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddForm({
  branchId,
  shifts,
  onDone,
}: {
  branchId: string;
  shifts: { bit: number; name: string }[];
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [mask, setMask] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError(t("sa27.wait.errName"));
    const digits = phone.replace(/\D/g, "");
    if (phone && digits.length < 10) return setError(t("sa27.wait.errPhone"));
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      setError(null);
      const { error: err } = await supabase.from("waitlist").insert({
        branch_id: branchId,
        name: name.trim(),
        phone: digits || null,
        shift_mask: mask || null,
        note: note.trim() || null,
      });
      setBusy(false);
      if (err) return setError(t("sa27.wait.saveFailed"));
      toast.success(t("sa27.wait.added"));
      await qc.invalidateQueries({ queryKey: ["waitlist", branchId] });
      onDone();
    } catch (err) {
      showSaveError(err, () => void save(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="bg-muted/60 grid gap-3 rounded-2xl p-3" noValidate>
      <Field id="wl-name" label={t("sa27.wait.name")}>
        <Input
          id="wl-name"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-h-11 rounded-xl"
        />
      </Field>
      <Field id="wl-phone" label={t("sa27.wait.phone")}>
        <Input
          id="wl-phone"
          type="tel"
          inputMode="tel"
          maxLength={15}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="min-h-11 rounded-xl"
        />
      </Field>
      {shifts.length > 0 && (
        <div className="space-y-1.5">
          <span className="text-sm font-medium">{t("sa27.wait.shifts")}</span>
          <div className="flex flex-wrap gap-2">
            {shifts.map((s) => {
              const on = (mask & s.bit) !== 0;
              return (
                <button
                  key={s.bit}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setMask((m) => m ^ s.bit)}
                  className={cn(
                    "min-h-10 rounded-full px-4 text-sm font-semibold",
                    on ? "bg-primary text-primary-foreground" : "bg-background",
                  )}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
          <p className="text-muted-foreground text-xs">{t("sa27.wait.shiftsHelp")}</p>
        </div>
      )}
      <Field id="wl-note" label={t("sa27.wait.note")}>
        <Input
          id="wl-note"
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="min-h-11 rounded-xl"
        />
      </Field>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11 flex-1 rounded-full"
          onClick={onDone}
        >
          {t("libraries.cancel")}
        </Button>
        <Button type="submit" disabled={busy} className="min-h-11 flex-1 rounded-full">
          {busy && <Loader2 className="animate-spin" aria-hidden />}
          {t("sa27.wait.save")}
        </Button>
      </div>
    </form>
  );
}
