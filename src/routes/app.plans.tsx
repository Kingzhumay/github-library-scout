import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Loader2, Pencil, Plus, QrCode, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ShiftsSection, dialogClass } from "@/components/owner/BranchSettingsDialog";
import { HelpTip } from "@/components/owner/HelpTip";
import { UpiQr } from "@/components/owner/UpiQr";
import { OwnQrUpload } from "@/components/owner/OwnQrUpload";
import { useBranch } from "@/lib/branch-context";
import { useShifts } from "@/lib/branch-queries";
import { formatINR, slotMask, toAmount, toggleBit } from "@/lib/booking-helpers";
import { validatePlan, type FeePlan, type FeePlanKind } from "@/lib/fee-plan-helpers";
import { useFeePlans } from "@/lib/fee-plan-queries";
import { bitsInMask, setupErrorCode, type ShiftBit } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/app/plans")({
  head: () => ({
    meta: [
      { title: "Plans & shifts | LibraryPro" },
      { name: "description", content: "Your library's fee plans, shifts and UPI QR." },
      { property: "og:title", content: "Plans & shifts | LibraryPro" },
      { property: "og:description", content: "Your library's fee plans, shifts and UPI QR." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const UPI_RE = /^[\w.-]{2,}@[\w.-]{2,}$/;

function Page() {
  const { t } = useTranslation();
  const { branch, limits, isOwner, isLoading, isError } = useBranch();
  const plans = useFeePlans(branch?.id);
  const shifts = useShifts(branch?.id);
  const [editing, setEditing] = useState<FeePlan | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const qc = useQueryClient();
  const canEdit = isOwner && limits.writable;

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-40 rounded-[20px]" />
      </div>
    );
  }
  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("feePlans.title")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  const rows = plans.data?.rows ?? [];
  const shiftList = shifts.data ?? [];
  const shiftNames = (mask: number | null) =>
    mask
      ? bitsInMask(mask)
          .map((b) => shiftList.find((s) => s.bit === b)?.name ?? `#${b}`)
          .join(" + ")
      : t("feePlans.anyShift");

  const remove = async (p: FeePlan) => {
    if (!window.confirm(t("feePlans.deleteConfirm", { name: p.name }))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDeleting(p.id);
    const { error } = await supabase.from("fee_plans").delete().eq("id", p.id);
    setDeleting(null);
    if (error) {
      toast.error(t(`setup.err.${setupErrorCode(error)}`));
      return;
    }
    await qc.invalidateQueries({ queryKey: ["fee-plans", branch.id] });
    toast(t("feePlans.deleted"));
  };

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">{t("feePlans.title")}</h1>
        <p className="text-muted-foreground text-sm">{t("feePlans.subtitle")}</p>
      </header>
      {!isOwner && <p className="bg-muted rounded-xl px-4 py-3 text-sm">{t("setup.ownerOnly")}</p>}

      <section
        className="bg-card shadow-soft space-y-3 rounded-[20px] p-5"
        aria-labelledby="fp-title"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <h2 id="fp-title" className="font-semibold">
              {t("feePlans.listTitle")}
            </h2>
            <HelpTip text={t("feePlans.help")} />
          </div>
          {canEdit && plans.data?.ready && (
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={() => setEditing("new")}
            >
              <Plus strokeWidth={1.75} aria-hidden />
              {t("feePlans.add")}
            </Button>
          )}
        </div>
        {plans.isLoading ? (
          <Loader2 className="text-muted-foreground size-5 animate-spin" aria-hidden />
        ) : !plans.data?.ready ? (
          <p className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm">{t("feePlans.pending")}</p>
        ) : rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("feePlans.empty")}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {rows.map((p) => (
              <li
                key={p.id}
                className={cn(
                  "bg-muted flex min-h-16 items-center gap-3 rounded-xl px-4 py-3",
                  !p.active && "opacity-60",
                )}
              >
                <CalendarClock
                  className="text-primary size-5 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {p.name}
                    {!p.active && (
                      <span className="text-muted-foreground ml-2 text-xs font-normal">
                        {t("feePlans.hidden")}
                      </span>
                    )}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {p.kind === "trial"
                      ? t("feePlans.trialLine", { days: p.days ?? 0, rate: formatINR(p.price) })
                      : t("feePlans.monthLine", {
                          months: p.months ?? 1,
                          price: formatINR(p.price),
                        })}
                    {p.locker_fee > 0 &&
                      ` · ${t("feePlans.lockerLine", { fee: formatINR(p.locker_fee) })}`}
                    {" · "}
                    {shiftNames(p.slot_mask)}
                  </p>
                </div>
                {canEdit && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 rounded-full"
                      aria-label={t("feePlans.edit", { name: p.name })}
                      onClick={() => setEditing(p)}
                    >
                      <Pencil strokeWidth={1.75} aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive size-11 rounded-full"
                      aria-label={t("feePlans.delete", { name: p.name })}
                      disabled={deleting === p.id}
                      onClick={() => remove(p)}
                    >
                      {deleting === p.id ? (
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
      </section>

      <UpiSection canEdit={canEdit} />

      <section className="bg-card shadow-soft rounded-[20px] p-5">
        <ShiftsSection branchId={branch.id} canEdit={canEdit} maxShifts={limits.max_shifts} />
      </section>

      <PlanDialog
        branchId={branch.id}
        plan={editing}
        nextSort={rows.length}
        onClose={() => setEditing(null)}
      />
    </div>
  );
}

function UpiSection({ canEdit }: { canEdit: boolean }) {
  const { t } = useTranslation();
  const { branch } = useBranch();
  const qc = useQueryClient();
  const [upi, setUpi] = useState(branch?.upi_id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setUpi(branch?.upi_id ?? ""), [branch?.upi_id]);
  if (!branch) return null;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const v = upi.trim();
    if (v && !UPI_RE.test(v)) return setError(t("feePlans.upiInvalid"));
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      setError(null);
      const { error: err } = await supabase
        .from("branches")
        // A new UPI ID replaces the uploaded QR, so the two never point to different accounts.
        .update(
          branch.upi_qr && (v || null) !== branch.upi_id
            ? { upi_id: v || null, upi_qr: null }
            : { upi_id: v || null },
        )
        .eq("id", branch.id);
      setBusy(false);
      if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
      await qc.invalidateQueries({ queryKey: ["branches"] });
      toast(t("setup.saved"));
    } catch (err) {
      showSaveError(err, () => void save(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="bg-card shadow-soft space-y-3 rounded-[20px] p-5"
      aria-labelledby="upi-title"
    >
      <div className="flex items-center gap-1">
        <QrCode className="text-primary size-5" strokeWidth={1.75} aria-hidden />
        <h2 id="upi-title" className="font-semibold">
          {t("feePlans.qrTitle")}
        </h2>
        <HelpTip text={t("feePlans.qrHelp")} />
      </div>
      <form onSubmit={save} className="flex flex-wrap items-end gap-3" noValidate>
        <div className="grid min-w-52 flex-1 gap-2">
          <label htmlFor="plan-upi" className="text-sm font-medium">
            {t("setup.upi")}
          </label>
          <Input
            id="plan-upi"
            value={upi}
            disabled={!canEdit}
            placeholder="library@upi"
            autoComplete="off"
            onChange={(e) => setUpi(e.target.value)}
            className="min-h-11 rounded-xl"
          />
        </div>
        {canEdit && (
          <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {t("setup.save")}
          </Button>
        )}
      </form>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <OwnQrUpload branch={branch} canEdit={canEdit} />
      {branch.upi_id || branch.upi_qr ? (
        <UpiQr upiId={branch.upi_id} qr={branch.upi_qr} payee={branch.name} />
      ) : (
        <p className="text-muted-foreground text-sm">{t("feePlans.qrEmpty")}</p>
      )}
    </section>
  );
}

function PlanDialog({
  branchId,
  plan,
  nextSort,
  onClose,
}: {
  branchId: string;
  plan: FeePlan | "new" | null;
  nextSort: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const shifts = useShifts(branchId);
  const editing = plan && plan !== "new" ? plan : null;
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FeePlanKind>("monthly");
  const [length, setLength] = useState("1");
  const [price, setPrice] = useState("");
  const [locker, setLocker] = useState("");
  const [bits, setBits] = useState<ShiftBit[]>([]);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!plan) return;
    setName(editing?.name ?? "");
    setKind(editing?.kind ?? "monthly");
    setLength(
      String(editing ? ((editing.kind === "trial" ? editing.days : editing.months) ?? 1) : 1),
    );
    setPrice(editing ? String(editing.price) : "");
    setLocker(editing?.locker_fee ? String(editing.locker_fee) : "");
    setBits(editing?.slot_mask ? bitsInMask(editing.slot_mask) : []);
    setActive(editing?.active ?? true);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const invalid = validatePlan({ name, kind, length, price, locker });
    if (invalid) return setError(t(`feePlans.invalid.${invalid}`));
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      setError(null);
      const n = Number(length);
      const row = {
        name: name.trim(),
        kind,
        months: kind === "monthly" ? n : null,
        days: kind === "trial" ? n : null,
        price: toAmount(price),
        locker_fee: toAmount(locker),
        slot_mask: bits.length ? slotMask(bits) : null,
        active,
      };
      const { error: err } = editing
        ? await supabase.from("fee_plans").update(row).eq("id", editing.id)
        : await supabase.from("fee_plans").insert({ ...row, branch_id: branchId, sort: nextSort });
      setBusy(false);
      if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
      await qc.invalidateQueries({ queryKey: ["fee-plans", branchId] });
      toast(t("feePlans.saved"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  const shiftList = shifts.data ?? [];
  return (
    <Dialog open={!!plan} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{editing ? t("feePlans.editTitle") : t("feePlans.add")}</DialogTitle>
            <DialogDescription>{t("feePlans.formHelp")}</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2" role="radiogroup" aria-label={t("feePlans.type")}>
            {(["monthly", "trial"] as const).map((k) => (
              <Button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                variant={kind === k ? "default" : "outline"}
                className="min-h-11 flex-1 rounded-full"
                onClick={() => {
                  setKind(k);
                  if (k === "trial" && !editing) {
                    setLength("3");
                    if (!price) setPrice("50");
                  }
                }}
              >
                {t(`feePlans.kind.${k}`)}
              </Button>
            ))}
          </div>
          <div className="grid gap-2">
            <label htmlFor="fp-name" className="text-sm font-medium">
              {t("feePlans.name")}
            </label>
            <Input
              id="fp-name"
              maxLength={40}
              value={name}
              placeholder={t(
                kind === "trial" ? "feePlans.trialPlaceholder" : "feePlans.namePlaceholder",
              )}
              onChange={(e) => setName(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="grid gap-2">
              <label htmlFor="fp-len" className="text-sm font-medium">
                {t(kind === "trial" ? "feePlans.days" : "feePlans.months")}
              </label>
              <Input
                id="fp-len"
                type="number"
                inputMode="numeric"
                min={1}
                max={kind === "trial" ? 60 : 24}
                value={length}
                onChange={(e) => setLength(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </div>
            <div className="grid gap-2">
              <label htmlFor="fp-price" className="text-sm font-medium">
                {t(kind === "trial" ? "feePlans.perDay" : "feePlans.price")}
              </label>
              <Input
                id="fp-price"
                type="number"
                inputMode="decimal"
                min={0}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="min-h-11 rounded-xl"
              />
            </div>
          </div>
          {kind === "trial" && (
            <p className="text-muted-foreground -mt-2 text-xs">{t("feePlans.trialHelp")}</p>
          )}
          <div className="grid gap-2">
            <label htmlFor="fp-locker" className="text-sm font-medium">
              {t("feePlans.locker")}
            </label>
            <Input
              id="fp-locker"
              type="number"
              inputMode="decimal"
              min={0}
              value={locker}
              onChange={(e) => setLocker(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </div>
          {shiftList.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">{t("feePlans.shifts")}</legend>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant={bits.length === 0 ? "default" : "outline"}
                  aria-pressed={bits.length === 0}
                  className="min-h-11 rounded-full"
                  onClick={() => setBits([])}
                >
                  {t("feePlans.anyShift")}
                </Button>
                <Button
                  type="button"
                  variant={
                    bits.length === shiftList.length && shiftList.length > 1 ? "default" : "outline"
                  }
                  aria-pressed={bits.length === shiftList.length}
                  className="min-h-11 rounded-full"
                  onClick={() => setBits(shiftList.map((s) => s.bit))}
                >
                  {t("admit.fullDay")}
                </Button>
                {shiftList.map((s) => (
                  <Button
                    key={s.id}
                    type="button"
                    variant={
                      bits.includes(s.bit) && bits.length < shiftList.length ? "default" : "outline"
                    }
                    aria-pressed={bits.includes(s.bit)}
                    className="min-h-11 rounded-full"
                    onClick={() => setBits((b) => toggleBit(b, s.bit))}
                  >
                    {s.name}
                  </Button>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">{t("feePlans.shiftsHelp")}</p>
            </fieldset>
          )}
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              className="accent-primary size-5"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            {t("feePlans.active")}
          </label>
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
              {t("feePlans.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
