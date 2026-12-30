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

/**
 * 30 Dec: short chips under a plan name for owners (Subscription → Choose a plan):
 * seats, branches, shifts + only the features the plan includes.
 */
export function PlanChips({ plan }: { plan: Partial<PlanWithFeatures> }) {
  const { t } = useTranslation();
  const f = plan.features ?? {};
  const items: string[] = [];
  if (typeof plan.max_seats === "number")
    items.push(t("planFeatures.seats", { n: plan.max_seats }));
  if (typeof plan.max_branches === "number")
    items.push(t("planFeatures.branches", { n: plan.max_branches }));
  if (typeof plan.max_shifts === "number")
    items.push(t("planFeatures.shifts", { n: plan.max_shifts }));
  for (const k of PLAN_FEATURES) if (f[k] === true) items.push(t(`planFeatures.f.${k}`));
  if (!items.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t("planFeatures.includes")}>
      {items.map((label) => (
        <li
          key={label}
          className="bg-muted text-foreground/80 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium"
        >
          <Check className="size-3 shrink-0 text-emerald-600" strokeWidth={2.25} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  );
}
