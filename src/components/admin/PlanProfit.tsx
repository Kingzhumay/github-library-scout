import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import type { PlanRow } from "@/lib/admin-data";
import type { PlanLibraryCount } from "@/lib/plan-compare";
import {
  DEFAULT_USD_TO_INR,
  ESTIMATE_STORAGE_KEY,
  PROFIT_RATE_STORAGE_KEY,
  USD_TO_INR_CHECKED_ON,
  getPaidPlanNeed,
  planProfit,
  readCalculatorInputs,
} from "@/lib/plan-profit";

const inr = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Number(n)).toLocaleString("en-IN")}`;

function readStorage(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Step 3.3: real profit, paid-plan cost (USD→INR) and break-even on Super Admin → Plans.
 * Browser maths only, from the plans + library counts already loaded and the calculator
 * inputs saved on this device. No network call.
 */
export function PlanProfit({
  plans,
  counts,
}: {
  plans: PlanRow[];
  /** null while library counts are loading or unavailable. */
  counts: PlanLibraryCount | null;
}) {
  const { t } = useTranslation();
  const [rate, setRate] = useState(String(DEFAULT_USD_TO_INR));
  const [calcRaw, setCalcRaw] = useState<string | null>(null);

  // Read saved values after mount (no SSR mismatch).
  useEffect(() => {
    const saved = readStorage(PROFIT_RATE_STORAGE_KEY);
    if (saved) setRate(saved);
    setCalcRaw(readStorage(ESTIMATE_STORAGE_KEY));
  }, []);

  const onRate = (v: string) => {
    setRate(v);
    try {
      window.localStorage.setItem(PROFIT_RATE_STORAGE_KEY, v);
    } catch {
      // storage unavailable: still works for this visit
    }
  };

  const need = useMemo(() => getPaidPlanNeed(readCalculatorInputs(calcRaw)), [calcRaw]);
  const p = counts ? planProfit(plans, counts, need.usdPerMonth, rate) : null;
  const planName = t(`estimateCalc.${need.plan}`);
  const checkedOn = new Date(`${USD_TO_INR_CHECKED_ON}T00:00:00+05:30`).toLocaleDateString(
    "en-IN",
    { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" },
  );
  const libs = (n: number | null) =>
    n == null ? t("planProfit.noPrice") : t("planProfit.libraries", { count: n });

  return (
    <section className="bg-card shadow-soft space-y-3 rounded-lg p-4" data-testid="plan-profit">
      <div>
        <h2 className="font-semibold">{t("planProfit.title")}</h2>
        <p className="text-muted-foreground mt-1 text-xs">{t("planProfit.help")}</p>
      </div>
      {!p ? (
        <p className="text-muted-foreground text-sm">…</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            <div className="bg-muted rounded-xl px-3 py-2">
              <dt className="text-muted-foreground text-xs">{t("planProfit.earnings")}</dt>
              <dd className="font-semibold tabular-nums" data-testid="plan-profit-earnings">
                {inr(p.earningsMonthly)}
              </dd>
            </div>
            <div className="bg-muted rounded-xl px-3 py-2">
              <dt className="text-muted-foreground text-xs">{t("planProfit.costNow")}</dt>
              <dd className="font-semibold tabular-nums">{inr(p.costNowInr)}</dd>
            </div>
            <div className="bg-muted rounded-xl px-3 py-2">
              <dt className="text-muted-foreground text-xs">{t("planProfit.profitNow")}</dt>
              <dd className="font-semibold tabular-nums" data-testid="plan-profit-now">
                {inr(p.profitNow)}
              </dd>
            </div>
            <div className="bg-muted rounded-xl px-3 py-2">
              <dt className="text-muted-foreground text-xs">{t("planProfit.breakEvenNow")}</dt>
              <dd className="font-semibold tabular-nums">{libs(p.breakEvenNow)}</dd>
            </div>
          </dl>

          <div className="bg-muted/50 grid gap-3 rounded-xl p-3">
            <p className="text-sm font-semibold">{t("planProfit.paidTitle")}</p>
            <p className="text-sm" data-testid="plan-profit-need">
              {need.libraries == null
                ? t("planProfit.needNever", { plan: planName })
                : t("planProfit.needAt", { count: need.libraries, plan: planName })}
            </p>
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
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t("planProfit.paidCost", { plan: planName })}
                </dt>
                <dd className="font-semibold tabular-nums" data-testid="plan-profit-paid-cost">
                  {need.usageOnly
                    ? t("estimateCalc.rangePriceUsageOnly")
                    : `${inr(p.paidPlanCostInr)} ($${need.usdPerMonth})`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">{t("planProfit.profitPaid")}</dt>
                <dd className="font-semibold tabular-nums" data-testid="plan-profit-paid">
                  {inr(p.profitOnPaidPlan)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">{t("planProfit.breakEvenPaid")}</dt>
                <dd className="font-semibold tabular-nums" data-testid="plan-profit-breakeven">
                  {libs(p.breakEvenPaidPlan)}
                </dd>
              </div>
            </dl>
            <p className="text-muted-foreground text-xs">{t("planProfit.paidNote")}</p>
          </div>
        </>
      )}
    </section>
  );
}
