import { Check, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** Feature keys stored in plans.features (jsonb). */
export const PLAN_FEATURES = [
  "staff",
  "expenses",
  "waitlist",
  "id_cards",
  "backup_restore",
] as const;
export type PlanFeatureKey = (typeof PLAN_FEATURES)[number];

export type PlanWithFeatures = {
  max_seats: number;
  max_branches: number;
  max_shifts: number;
  features?: Record<string, unknown> | null;
};

/** "What's included": limits + a tick / cross for every feature. */
export function PlanFeatures({
  plan,
  compact = false,
}: {
  plan: PlanWithFeatures;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const f = plan.features ?? {};
  return (
    <ul className={cn("grid gap-1.5 text-sm", compact && "text-xs")}>
      <li className="flex items-center gap-2">
        <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2} aria-hidden />
        {t("planFeatures.seats", { n: plan.max_seats })}
      </li>
      <li className="flex items-center gap-2">
        <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2} aria-hidden />
        {t("planFeatures.branches", { n: plan.max_branches })}
      </li>
      <li className="flex items-center gap-2">
        <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2} aria-hidden />
        {t("planFeatures.shifts", { n: plan.max_shifts })}
      </li>
      {PLAN_FEATURES.map((k) => {
        const on = f[k] === true;
        return (
          <li key={k} className={cn("flex items-center gap-2", !on && "text-muted-foreground")}>
            {on ? (
              <Check className="size-4 shrink-0 text-emerald-600" strokeWidth={2} aria-hidden />
            ) : (
              <X className="size-4 shrink-0 opacity-60" strokeWidth={2} aria-hidden />
            )}
            <span className={cn(!on && "line-through decoration-1")}>
              {t(`planFeatures.f.${k}`)}
            </span>
            <span className="sr-only">
              {on ? t("planFeatures.included") : t("planFeatures.notIncluded")}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
