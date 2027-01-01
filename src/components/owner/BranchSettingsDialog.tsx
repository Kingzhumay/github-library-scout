import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { todayIST } from "@/lib/admin-data";
import { MessagesSection } from "@/components/owner/MessagesSection";
import { useBranch } from "@/lib/branch-context";
import { useShifts } from "@/lib/branch-queries";
import {
  freeBits,
  hhmm,
  joinWifi,
  setupErrorCode,
  splitWifi,
  type ShiftBit,
  type ShiftRow,
} from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { overlappingShift } from "@/lib/fee-plan-helpers";
import { QuickShiftSetup } from "./QuickShiftSetup";
import { StudentsPerPhoneSetting } from "./StudentsPerPhoneSetting";
import { PinEveryCheckinSetting } from "./PinEveryCheckinSetting";
import { BookingRequestsPerDaySetting } from "./BookingRequestsPerDaySetting";
import { showSaveError } from "@/lib/save-guard";

export const dialogClass =
  "bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill";

const branchInput = z.object({
  name: z.string().trim().min(2).max(80),
  address: z.string().trim().max(300),
  default_fee: z.union([z.literal(""), z.coerce.number().min(0).max(1000000)]),
  general_seats: z.coerce.number().int().min(0).max(10000),
  upi_id: z.union([
    z.literal(""),
    z
      .string()
      .trim()
      .regex(/^[\w.-]{2,}@[\w.-]{2,}$/),
  ]),
  reminder_days: z.coerce.number().int().min(0).max(60),
});

type Form = {
  name: string;
  address: string;
  default_fee: string;
  general_seats: string;
  upi_id: string;
  wifi_network: string;
  wifi_password: string;
  rules_text: string;
  reminder_days: string;
};

export function BranchSettingsDialog() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { branch, isOwner, limits, settingsOpen, setSettingsOpen, viewAs } = useBranch();
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = isOwner && limits.writable;

  useEffect(() => {
    if (!settingsOpen || !branch) return;
    const wifi = splitWifi(branch.wifi_text);
    setForm({
      name: branch.name,
      address: branch.address ?? "",
      default_fee: branch.default_fee == null ? "" : String(branch.default_fee),
      general_seats: String(branch.general_seats),
      upi_id: branch.upi_id ?? "",
      wifi_network: wifi.network,
      wifi_password: wifi.password,
      rules_text: branch.rules_text ?? "",
      reminder_days: String(branch.reminder_days),
    });
    setError(null);
  }, [settingsOpen, branch]);

  const set = (k: keyof Form) => (v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || !branch) return;
    const parsed = branchInput.safeParse(form);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      return setError(t(`setup.invalid.${String(field)}`));
    }
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const d = parsed.data;
      const { error: err } = await supabase
        .from("branches")
        .update({
          name: d.name,
          address: d.address || null,
          default_fee: d.default_fee === "" ? null : d.default_fee,
          general_seats: d.general_seats,
          upi_id: d.upi_id || null,
          // Changing the UPI ID drops the uploaded QR (Step 13E-2b) so both stay the same account.
          ...(branch.upi_qr && (d.upi_id || null) !== branch.upi_id ? { upi_qr: null } : {}),
          wifi_text: joinWifi(form.wifi_network, form.wifi_password),
          rules_text: form.rules_text.trim() || null,
          reminder_days: d.reminder_days,
        })
        .eq("id", branch.id);
      setBusy(false);
      if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
      toast(t("setup.saved"));
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  const field = (k: keyof Form, label: string, props: Record<string, unknown> = {}) => (
    <div className="grid gap-2">
      <label htmlFor={`branch-${k}`} className="text-sm font-medium">
        {t(label)}
      </label>
      <Input
        id={`branch-${k}`}
        value={form?.[k] ?? ""}
        disabled={!canEdit}
        onChange={(e) => set(k)(e.target.value)}
        className="min-h-11 rounded-xl"
        {...props}
      />
    </div>
  );

  return (
    <Dialog open={settingsOpen} onOpenChange={(o) => !busy && setSettingsOpen(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("setup.title")}</DialogTitle>
          <DialogDescription>{branch?.name}</DialogDescription>
        </DialogHeader>
        {!isOwner && (
          <p className="bg-muted rounded-xl px-4 py-3 text-sm">{t("setup.ownerOnly")}</p>
        )}
        {isOwner && !limits.writable && (
          <p className="bg-muted rounded-xl px-4 py-3 text-sm">
            {viewAs ? t("setup.viewOnly") : t("setup.locked")}
          </p>
        )}
        {form && (
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            {field("name", "setup.name", { maxLength: 80 })}
            {field("address", "setup.address", { maxLength: 300 })}
            <div className="grid grid-cols-2 gap-4">
              {field("default_fee", "setup.defaultFee", {
                type: "number",
                inputMode: "decimal",
                min: 0,
              })}
              {field("general_seats", "setup.generalSeats", {
                type: "number",
                inputMode: "numeric",
                min: 0,
              })}
            </div>
            <p className="text-muted-foreground -mt-2 text-xs">{t("setup.generalHelp")}</p>
            {field("upi_id", "setup.upi", { placeholder: "library@upi", autoComplete: "off" })}
            <div className="grid grid-cols-2 gap-4">
              {field("wifi_network", "setup.wifiNetwork", { autoComplete: "off" })}
              {field("wifi_password", "setup.wifiPassword", { autoComplete: "off" })}
            </div>
            <div className="grid gap-2">
              <label htmlFor="branch-rules" className="text-sm font-medium">
                {t("setup.rules")}
              </label>
              <Textarea
                id="branch-rules"
                rows={4}
                maxLength={2000}
                disabled={!canEdit}
                value={form.rules_text}
                onChange={(e) => set("rules_text")(e.target.value)}
                className="rounded-xl"
              />
            </div>
            {field("reminder_days", "setup.reminderDays", {
              type: "number",
              inputMode: "numeric",
              min: 0,
              max: 60,
            })}
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            {canEdit && (
              <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
                {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
                {t("setup.save")}
              </Button>
            )}
          </form>
        )}
        {branch && isOwner && <StudentsPerPhoneSetting branchId={branch.id} canEdit={canEdit} />}
        {branch && isOwner && <PinEveryCheckinSetting branchId={branch.id} canEdit={canEdit} />}
        {branch && isOwner && (
          <BookingRequestsPerDaySetting branchId={branch.id} canEdit={canEdit} />
        )}
        {branch && <MessagesSection branch={branch} canEdit={canEdit} />}
        {branch && (
          <ShiftsSection branchId={branch.id} canEdit={canEdit} maxShifts={limits.max_shifts} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ShiftsSection({
  branchId,
  canEdit,
  maxShifts,
}: {
  branchId: string;
  canEdit: boolean;
  maxShifts: number | null;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const shifts = useShifts(branchId);
  const [editing, setEditing] = useState<ShiftRow | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const list = shifts.data ?? [];
  const limit = Math.min(maxShifts ?? 4, 4);
  const full = list.length >= limit;

  const remove = async (shift: ShiftRow) => {
    if (!window.confirm(t("shifts.deleteConfirm", { name: shift.name }))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDeleting(shift.id);
    try {
      // Only allowed when no running/upcoming active booking uses this shift bit.
      const { data, error } = await supabase
        .from("bookings")
        .select("slot_mask")
        .eq("branch_id", branchId)
        .eq("status", "active")
        .gte("end_date", todayIST())
        .limit(3000);
      if (error) throw error;
      if ((data ?? []).some((b: { slot_mask: number }) => (b.slot_mask & shift.bit) !== 0)) {
        toast(t("shifts.inUse"));
        return;
      }
      const { error: delErr } = await supabase.from("shifts").delete().eq("id", shift.id);
      if (delErr) throw delErr;
      await queryClient.invalidateQueries({ queryKey: ["shifts", branchId] });
      toast(t("shifts.deleted"));
    } catch (err) {
      toast(t(`setup.err.${setupErrorCode(err)}`));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <section className="grid gap-3 border-t pt-4" aria-labelledby="shifts-title">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 id="shifts-title" className="font-semibold">
            {t("shifts.title")}
          </h3>
          <p className="text-muted-foreground text-xs">
            {t("shifts.usage", { used: list.length, max: limit })}
          </p>
        </div>
        {canEdit && (
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            disabled={full}
            onClick={() => setEditing("new")}
          >
            <Plus strokeWidth={1.75} aria-hidden />
            {t("shifts.add")}
          </Button>
        )}
      </div>
      {canEdit && full && (
        <p className="text-muted-foreground text-xs">{t("setup.err.LP_LIMIT_SHIFTS")}</p>
      )}
      {shifts.isLoading ? (
        <Loader2 className="text-muted-foreground size-5 animate-spin" aria-hidden />
      ) : list.length === 0 ? (
        <div className="grid gap-2">
          <p className="text-muted-foreground text-sm">{t("shifts.empty")}</p>
          {canEdit && <QuickShiftSetup branchId={branchId} isOwner writable={canEdit} />}
          {canEdit && <p className="text-muted-foreground text-xs">{t("shifts.firstHint")}</p>}
        </div>
      ) : (
        <ul className="grid gap-2">
          {list.map((s) => (
            <li
              key={s.id}
              className="bg-muted flex min-h-14 items-center gap-3 rounded-xl px-4 py-2"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{s.name}</p>
                <p className="text-muted-foreground text-xs">
                  {hhmm(s.start_time)}–{hhmm(s.end_time)} · {t("shifts.slot", { bit: s.bit })}
                </p>
              </div>
              {canEdit && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 rounded-full"
                    aria-label={t("shifts.edit", { name: s.name })}
                    onClick={() => setEditing(s)}
                  >
                    <Pencil strokeWidth={1.75} aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive size-11 rounded-full"
                    aria-label={t("shifts.delete", { name: s.name })}
                    disabled={deleting === s.id}
                    onClick={() => remove(s)}
                  >
                    {deleting === s.id ? (
                      <Loader2 className="animate-spin" aria-hidden />
                    ) : (
                      <Trash2 strokeWidth={1.75} aria-hidden />
                    )}
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <ShiftDialog
        branchId={branchId}
        shifts={list}
        shift={editing}
        onClose={() => setEditing(null)}
      />
    </section>
  );
}

function ShiftDialog({
  branchId,
  shifts,
  shift,
  onClose,
}: {
  branchId: string;
  shifts: ShiftRow[];
  shift: ShiftRow | "new" | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [bit, setBit] = useState<ShiftBit | 0>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = shift && shift !== "new" ? shift : null;
  const bits = freeBits(shifts, editing?.bit);

  useEffect(() => {
    if (!shift) return;
    setName(editing?.name ?? "");
    setStart(editing ? hhmm(editing.start_time) : "");
    setEnd(editing ? hhmm(editing.end_time) : "");
    setBit(editing?.bit ?? bits[0] ?? 0);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shift]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError(t("shifts.errName"));
    if (!start || !end) return setError(t("shifts.errTime"));
    if (start === end) return setError(t("shifts.errSame"));
    const clash = overlappingShift(shifts, { start_time: start, end_time: end }, editing?.id);
    if (clash)
      return setError(
        t("shifts.errOverlap", {
          name: clash.name,
          time: `${hhmm(clash.start_time)}–${hhmm(clash.end_time)}`,
        }),
      );
    if (!bit) return setError(t("setup.err.LP_LIMIT_SHIFTS"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const row = { name: name.trim(), start_time: start, end_time: end, bit };
      const { error: err } = editing
        ? await supabase.from("shifts").update(row).eq("id", editing.id)
        : await supabase.from("shifts").insert({ ...row, branch_id: branchId });
      setBusy(false);
      if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
      await queryClient.invalidateQueries({ queryKey: ["shifts", branchId] });
      toast(t("shifts.saved"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!shift} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={`${dialogClass} z-[80]`}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{editing ? t("shifts.editTitle") : t("shifts.add")}</DialogTitle>
            <DialogDescription>{t("shifts.help")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <label htmlFor="shift-name" className="text-sm font-medium">
              {t("shifts.name")}
            </label>
            <Input
              id="shift-name"
              maxLength={40}
              placeholder={t("shifts.namePlaceholder")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <label htmlFor="shift-start" className="text-sm font-medium">
                {t("shifts.start")}
              </label>
              <Input
                id="shift-start"
                type="time"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </div>
            <div className="grid gap-2">
              <label htmlFor="shift-end" className="text-sm font-medium">
                {t("shifts.end")}
              </label>
              <Input
                id="shift-end"
                type="time"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </div>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-2 text-sm font-medium">{t("shifts.slotLabel")}</legend>
            <div className="flex flex-wrap gap-2">
              {([1, 2, 4, 8] as const).map((b) => {
                const available = bits.includes(b);
                return (
                  <Button
                    key={b}
                    type="button"
                    variant={bit === b ? "default" : "outline"}
                    disabled={!available}
                    aria-pressed={bit === b}
                    className="min-h-11 min-w-11 rounded-full"
                    onClick={() => setBit(b)}
                  >
                    {b}
                  </Button>
                );
              })}
            </div>
            <p className="text-muted-foreground text-xs">{t("shifts.slotHelp")}</p>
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
              onClick={onClose}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("shifts.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
