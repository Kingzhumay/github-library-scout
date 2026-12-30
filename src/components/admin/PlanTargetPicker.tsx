import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { getSupabase } from "@/lib/supabase";
import { STALE_MS } from "@/lib/refresh";

type PlanChip = { id: string; name: string; active: boolean };

/** Every plan (hidden ones too), so plans made later show up here on their own. */
export function usePlanChips() {
  return useQuery({
    queryKey: ["plans", "target-chips"],
    staleTime: STALE_MS,
    queryFn: async (): Promise<PlanChip[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("plans")
        .select("id, name, active")
        .order("price");
      if (error) throw error;
      return (data ?? []) as PlanChip[];
    },
  });
}

/**
 * Which plans get this announcement. Empty selection = "All plans" (incl. future plans).
 * Tapping a plan narrows it; tapping "All plans" clears the selection.
 */
export function PlanTargetPicker({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const plans = usePlanChips();
  const all = value.length === 0;
  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const chip = (on: boolean) =>
    cn(
      "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors",
      on
        ? "border-primary bg-primary text-primary-foreground"
        : "border-border bg-background text-foreground hover:bg-muted",
      disabled && "pointer-events-none opacity-50",
    );
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{t("upd.plans")}</legend>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip(all)} aria-pressed={all} onClick={() => onChange([])}>
          {all && <Check className="size-4" strokeWidth={2} aria-hidden />}
          {t("upd.allPlans")}
        </button>
        {(plans.data ?? []).map((p) => {
          const on = value.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className={chip(on)}
              aria-pressed={on}
              onClick={() => toggle(p.id)}
            >
              {on && <Check className="size-4" strokeWidth={2} aria-hidden />}
              {p.name}
              {!p.active && (
                <span className="text-[10px] font-semibold opacity-70">
                  ({t("upd.hiddenPlan")})
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">
        {all ? t("upd.allPlansHelp") : t("upd.somePlansHelp", { count: value.length })}
      </p>
      {disabled && <p className="text-xs text-amber-700 dark:text-amber-400">{t("upd.needsDb")}</p>}
    </fieldset>
  );
}

/** Short label for a list card: "All plans" or "Basic, Pro". */
export function planTargetLabel(
  ids: string[] | undefined,
  plans: PlanChip[] | undefined,
  allLabel: string,
): string {
  if (!ids || ids.length === 0) return allLabel;
  const names = new Map((plans ?? []).map((p) => [p.id, p.name]));
  return ids.map((id) => names.get(id) ?? "?").join(", ");
}
