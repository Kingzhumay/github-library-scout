import { Check, Minus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { PlanRow } from "@/lib/admin-data";
import { PLAN_FEATURES } from "@/components/admin/PlanFeatures";
import type { PlanLibraryCount } from "@/lib/plan-compare";

const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

/**
 * Step 3.1: all plans side by side (price, duration, limits, features, libraries now).
 * Rows = what is compared, columns = plans; scrolls sideways on a phone with the
 * first column kept in place.
 */
export function PlansComparison({
  plans,
  counts,
}: {
  plans: PlanRow[];
  /** null while library counts are loading or unavailable. */
  counts: PlanLibraryCount | null;
}) {
  const { t } = useTranslation();
  const th = "px-3 py-2 text-left align-bottom font-semibold whitespace-nowrap";
  const td = "px-3 py-2 align-top whitespace-nowrap tabular-nums";
  const sticky = "bg-card sticky left-0 z-10";
  const rows: { key: string; label: string; cell: (p: PlanRow) => React.ReactNode }[] = [
    { key: "price", label: t("planCompare.price"), cell: (p) => inr(p.price) },
    { key: "duration", label: t("planCompare.duration"), cell: () => t("planCompare.monthly") },
    { key: "seats", label: t("plans.seats"), cell: (p) => p.max_seats },
    { key: "branches", label: t("plans.branches"), cell: (p) => p.max_branches },
    { key: "shifts", label: t("plans.shifts"), cell: (p) => p.max_shifts },
    ...PLAN_FEATURES.map((k) => ({
      key: k,
      label: t(`planFeatures.f.${k}`),
      cell: (p: PlanRow) =>
        p.features?.[k] === true ? (
          <Check
            className="size-4 text-emerald-600"
            strokeWidth={2}
            aria-label={t("planFeatures.included")}
          />
        ) : (
          <Minus
            className="text-muted-foreground size-4"
            strokeWidth={2}
            aria-label={t("planFeatures.notIncluded")}
          />
        ),
    })),
    {
      key: "libraries",
      label: t("planCompare.librariesNow"),
      cell: (p) => (counts ? (counts.byPlan[p.id] ?? 0) : "…"),
    },
  ];

  return (
    <section className="bg-card shadow-soft space-y-3 rounded-lg p-4">
      <div>
        <h2 className="font-semibold">{t("planCompare.title")}</h2>
        <p className="text-muted-foreground mt-1 text-xs">{t("planCompare.help")}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm" data-testid="plans-comparison">
          <thead className="border-b">
            <tr>
              <th scope="col" className={cn(th, sticky, "text-muted-foreground text-xs")}>
                {t("planCompare.compare")}
              </th>
              {plans.map((p) => (
                <th key={p.id} scope="col" className={th}>
                  {p.name}
                  {!p.active && (
                    <span className="text-muted-foreground ml-1 text-xs font-normal">
                      ({t("plans.inactive")})
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.key}
                className={cn("border-b last:border-b-0", r.key === "libraries" && "font-semibold")}
              >
                <th scope="row" className={cn(td, sticky, "text-muted-foreground font-medium")}>
                  {r.label}
                </th>
                {plans.map((p) => (
                  <td key={p.id} className={td}>
                    {r.cell(p)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {counts && (
        <p className="text-muted-foreground text-xs" data-testid="plans-comparison-total">
          {t("planCompare.total", { total: counts.total, none: counts.withoutPlan })}
        </p>
      )}
    </section>
  );
}
