import { useState } from "react";
import { Loader2, Sun, SunMedium } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEFAULT_HALF_TIMES,
  quickShiftErrorCode,
  validHalfTimes,
  type HalfTimes,
} from "@/lib/quick-shift";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { showSaveError } from "@/lib/save-guard";

/**
 * Shown where a branch has NO shifts yet (everything is "full day").
 * "Full shift" is the current state; "Half shift" asks the two half times once and
 * creates them in one database call that keeps old students on full shift.
 * One RPC + one refetch of the small shifts list: no extra load.
 */
export function QuickShiftSetup({
  branchId,
  isOwner,
  writable,
}: {
  branchId: string;
  isOwner: boolean;
  writable: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [times, setTimes] = useState<HalfTimes>(DEFAULT_HALF_TIMES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tile = (on: boolean, disabled = false) =>
    cn(
      "flex min-h-14 flex-col items-start justify-center rounded-2xl border px-3 py-2 text-left text-sm transition-colors",
      on ? "border-primary bg-primary/10 ring-primary ring-1" : "bg-card hover:bg-accent",
      disabled && "cursor-not-allowed opacity-50 hover:bg-card",
    );

  const save = async () => {
    if (!validHalfTimes(times)) return setError(t("admit.quickErr.LP_BAD_TIMES"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const { error: err } = await supabase.rpc("lp_setup_full_half_shifts", {
        p_branch: branchId,
        p_first_name: t("admit.quickFirstName"),
        p_first_start: times.firstStart,
        p_first_end: times.firstEnd,
        p_second_name: t("admit.quickSecondName"),
        p_second_start: times.secondStart,
        p_second_end: times.secondEnd,
      });
      setBusy(false);
      if (err) return setError(t(`admit.quickErr.${quickShiftErrorCode(err)}`));
      // Shifts list + booking views (old full-day bookings now read as both halves).
      await Promise.all(
        [["shifts", branchId], ["bookings"], ["dues"], ["fee-plans"], ["waitlist"]].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
      toast(t("admit.quickSaved"));
      setOpen(false);
    } catch (err) {
      showSaveError(err, () => void save());
    } finally {
      setBusy(false);
    }
  };

  const canSetup = isOwner && writable;
  const field = (key: keyof HalfTimes, label: string) => (
    <div className="grid gap-1">
      <Label htmlFor={`qs-${key}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`qs-${key}`}
        type="time"
        value={times[key]}
        onChange={(e) => setTimes((v) => ({ ...v, [key]: e.target.value }))}
        className="min-h-11"
      />
    </div>
  );

  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={!open}
          className={tile(!open)}
          onClick={() => setOpen(false)}
        >
          <span className="flex items-center gap-1 font-semibold">
            <Sun className="size-4" strokeWidth={1.75} aria-hidden />
            {t("admit.quickFull")}
          </span>
          <span className="text-muted-foreground text-xs">{t("admit.quickFullHint")}</span>
        </button>
        <button
          type="button"
          aria-pressed={open}
          aria-expanded={open}
          disabled={!canSetup}
          className={tile(open, !canSetup)}
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
        >
          <span className="flex items-center gap-1 font-semibold">
            <SunMedium className="size-4" strokeWidth={1.75} aria-hidden />
            {t("admit.quickHalf")}
          </span>
          <span className="text-muted-foreground text-xs">{t("admit.quickHalfHint")}</span>
        </button>
      </div>
      {!isOwner && <p className="text-muted-foreground text-xs">{t("admit.quickOwnerOnly")}</p>}
      {open && canSetup && (
        <div className="bg-muted/40 grid gap-3 rounded-2xl border p-3">
          <p className="text-sm font-medium">{t("admit.quickTitle")}</p>
          <p className="text-muted-foreground text-xs">{t("admit.quickHelp")}</p>
          <p className="text-xs font-semibold">{t("admit.quickFirst")}</p>
          <div className="grid grid-cols-2 gap-2">
            {field("firstStart", t("admit.quickFrom"))}
            {field("firstEnd", t("admit.quickTo"))}
          </div>
          <p className="text-xs font-semibold">{t("admit.quickSecond")}</p>
          <div className="grid grid-cols-2 gap-2">
            {field("secondStart", t("admit.quickFrom"))}
            {field("secondEnd", t("admit.quickTo"))}
          </div>
          {error && (
            <p role="alert" className="text-destructive text-xs">
              {error}
            </p>
          )}
          <Button type="button" onClick={save} disabled={busy} className="min-h-11 rounded-full">
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {t("admit.quickSave")}
          </Button>
        </div>
      )}
    </div>
  );
}
