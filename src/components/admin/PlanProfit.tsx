import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { IndianRupee } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { PlanRow } from "@/lib/admin-data";
import type { PlanLibraryCount } from "@/lib/plan-compare";
import type { ActivityLevel, EstimateInputs } from "@/lib/estimate-calculator";
import {
  DEFAULT_USD_TO_INR,
  PROFIT_RATE_STORAGE_KEY,
  USD_TO_INR_CHECKED_ON,
  calculatorProfit,
} from "@/lib/plan-profit";

const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Number(n)).toLocaleString("en-IN")}`;
const MODES: ActivityLevel[] = ["normal", "medium", "peak"];

function readStorage(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export interface ProfitSource {
  plans: PlanRow[];
  /** null while library counts are loading or unavailable. */
  counts: PlanLibraryCount | null;
}

/**
 * Quick comparison calculator (Super Admin → Plans): library earnings and real profit for
 * the calculator's current values. Browser maths only, no network call.
 */
export function PlanProfit({ plans, counts, inputs }: ProfitSource & { inputs: EstimateInputs }) {
  const { t } = useTranslation();
  const [rate, setRate] = useState(String(DEFAULT_USD_TO_INR));

  useEffect(() => {
    const saved = readStorage(PROFIT_RATE_STORAGE_KEY);
    if (saved) setRate(saved);
  }, []);

  const onRate = (v: string) => {
    setRate(v);
    try {
      window.localStorage.setItem(PROFIT_RATE_STORAGE_KEY, v);
    } catch {
      // storage unavailable: still works for this visit
    }
  };

  const checkedOn = new Date(`${USD_TO_INR_CHECKED_ON}T00:00:00+05:30`).toLocaleDateString(
    "en-IN",
    { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" },
  );
  const libs = (n: number | null) =>
    n == null ? t("planProfit.noPrice") : t("planProfit.libraries", { count: n });
  const planNames = (list: string[]) =>
    list.length ? list.map((p) => t(`estimateCalc.${p}`)).join(" + ") : t("planProfit.freeOnly");

  if (!counts) {
    return (
      <section className="bg-background space-y-2 rounded-2xl border p-4" data-testid="plan-profit">
        <p className="text-muted-foreground text-sm">…</p>
      </section>
    );
  }
  const p = calculatorProfit(plans, counts, inputs, rate);
  const loss = p.profit < 0;

  return (
    <section className="bg-background space-y-3 rounded-2xl border p-4" data-testid="plan-profit">
      <div>
        <h3 className="text-muted-foreground flex items-center gap-2 text-xs font-semibold tracking-wider uppercase">
          <IndianRupee className="size-4" aria-hidden="true" />
          {t("planProfit.title")}
        </h3>
        <p className="text-muted-foreground mt-1 text-xs">{t("planProfit.help")}</p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div className="bg-muted rounded-xl px-3 py-2">
          <dt className="text-muted-foreground text-xs">{t("planProfit.earnings")}</dt>
          <dd className="font-semibold tabular-nums" data-testid="plan-profit-earnings">
            {inr(p.earningsNow)}
          </dd>
        </div>
        <div className="bg-muted rounded-xl px-3 py-2">
          <dt className="text-muted-foreground text-xs">
            {t("planProfit.projected", { count: inputs.libraries })}
          </dt>
          <dd className="font-semibold tabular-nums" data-testid="plan-profit-projected">
            {inr(p.projectedEarnings)}
          </dd>
        </div>
        <div className="bg-muted rounded-xl px-3 py-2">
          <dt className="text-muted-foreground text-xs">{t("planProfit.cost")}</dt>
          <dd className="font-semibold tabular-nums" data-testid="plan-profit-cost">
            {inr(p.costInr)}
            {p.costUsd > 0 ? ` ($${p.costUsd})` : ""}
          </dd>
          <dd className="text-muted-foreground text-[11px]">{planNames(p.paidPlans)}</dd>
        </div>
        <div
          className={cn(
            "rounded-xl px-3 py-2",
            loss
              ? "bg-destructive/10 text-destructive"
              : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
          )}
        >
          <dt className="text-xs opacity-80">{t("planProfit.profit")}</dt>
          <dd className="font-semibold tabular-nums" data-testid="plan-profit-now">
            {inr(p.profit)}
          </dd>
        </div>
        <div className="bg-muted col-span-2 rounded-xl px-3 py-2">
          <dt className="text-muted-foreground text-xs">{t("planProfit.breakEven")}</dt>
          <dd className="font-semibold tabular-nums" data-testid="plan-profit-breakeven">
            {libs(p.breakEven)}
          </dd>
        </div>
      </dl>

      <div className="grid gap-1.5" data-testid="plan-profit-modes">
        <p className="text-xs font-semibold">{t("planProfit.modesTitle")}</p>
        {MODES.map((mode) => {
          const m = calculatorProfit(plans, counts, inputs, rate, mode);
          return (
            <div
              key={mode}
              className={cn(
                "flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs",
                m.profit < 0 ? "bg-destructive/10 text-destructive" : "bg-muted",
                mode === inputs.activity && "ring-primary ring-2",
              )}
            >
              <span className="min-w-0">
                <span className="block font-semibold">{t(`estimateCalc.${mode}`)}</span>
                <span className="block opacity-80">{planNames(m.paidPlans)}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                <span className="block opacity-80">{inr(m.costInr)}</span>
                <span className="block font-semibold">{inr(m.profit)}</span>
              </span>
            </div>
          );
        })}
      </div>

      <div className="grid gap-2">
        <label htmlFor="plan-profit-rate" className="text-xs font-medium">
          {t("planProfit.rate")}
        </label>
        <Input
          id="plan-profit-rate"
          type="number"
          inputMode="decimal"
          min={1}
          step="0.01"
          value={rate}
          onChange={(e) => onRate(e.target.value)}
          className="min-h-11 rounded-xl"
        />
        <p className="text-muted-foreground text-xs">
          {t("planProfit.rateNote", { rate: p.usdToInr, date: checkedOn })}
        </p>
      </div>
      <p className="text-muted-foreground text-xs">
        {p.hasUsageOnly ? `${t("planProfit.usageOnlyNote")} ` : ""}
        {t("planProfit.paidNote")}
      </p>
    </section>
  );
}
