/**
 * Step 3.3: real profit, paid-plan cost (USD→INR) and break-even.
 * Pure maths in the browser from data already loaded. No network.
 */
import {
  CURRENT_MONTHLY_COST_INR,
  MAX_LIBRARIES,
  calculateEstimate,
  calculateMaximumCapacity,
  createDefaultInputs,
  findFirstLimit,
  getPaidPlanForMeter,
  getPaidPlanPrice,
  getPaidPlans,
  normalizeInputs,
  scaleToLibraries,
  type EstimateInputs,
  type PaidPlan,
} from "@/lib/estimate-calculator";
import type { PlanLibraryCount } from "@/lib/plan-compare";

/**
 * Editable default: USD→INR rate (RBI/market close ≈ ₹93.6 on 29 Dec 2026).
 * When you change it, also change `USD_TO_INR_CHECKED_ON`. The Super Admin can override it on screen.
 */
export const DEFAULT_USD_TO_INR = 93.6;
export const USD_TO_INR_CHECKED_ON = "2026-12-29";
export const USD_TO_INR_RANGE = [1, 1000] as const;

/** Same key the Estimate System Calculator saves its inputs under. */
export const ESTIMATE_STORAGE_KEY = "estimate-system-calculator:v1";
export const PROFIT_RATE_STORAGE_KEY = "plan-profit-usd-inr:v1";

/** Rate typed by the user → a safe number (bad input → default). */
export function normalizeUsdToInr(raw: unknown): number {
  const v = typeof raw === "number" ? raw : Number(String(raw ?? "").trim());
  if (!Number.isFinite(v) || v < USD_TO_INR_RANGE[0] || v > USD_TO_INR_RANGE[1]) {
    return DEFAULT_USD_TO_INR;
  }
  return Math.round(v * 100) / 100;
}

export interface PaidPlanNeed {
  /** Libraries at which the first free limit is crossed (null = not within the calculator range). */
  libraries: number | null;
  plan: PaidPlan;
  usdPerMonth: number;
  usageOnly: boolean;
}

/** From the calculator inputs: at how many libraries a paid plan is needed, and which one. */
export function getPaidPlanNeed(inputs: EstimateInputs): PaidPlanNeed {
  const cap = calculateMaximumCapacity(inputs);
  const libraries = cap.libraries >= MAX_LIBRARIES ? null : cap.libraries + 1;
  const at = scaleToLibraries(inputs, libraries ?? MAX_LIBRARIES);
  const plan = getPaidPlanForMeter(findFirstLimit(calculateEstimate(at).meters).id);
  const price = getPaidPlanPrice(plan);
  return { libraries, plan, usdPerMonth: price.usdPerMonth, usageOnly: price.usageOnly };
}

/** Calculator inputs saved on this device, else defaults (no live numbers here, no fetch). */
export function readCalculatorInputs(raw: string | null): EstimateInputs {
  const base = createDefaultInputs();
  if (!raw) return base;
  try {
    return normalizeInputs(JSON.parse(raw) as unknown, base);
  } catch {
    return base;
  }
}

export interface PlanProfit {
  /** Sum of plan price × libraries on it (per month). */
  earningsMonthly: number;
  payingLibraries: number;
  /** Average earning per paying library; falls back to the cheapest active paid plan. */
  perLibrary: number | null;
  costNowInr: number;
  profitNow: number;
  usdToInr: number;
  paidPlanCostInr: number;
  profitOnPaidPlan: number;
  /** Libraries needed to cover today's / the paid-plan cost (null = no price to divide by). */
  breakEvenNow: number | null;
  breakEvenPaidPlan: number | null;
}

const breakEven = (cost: number, perLibrary: number | null): number | null => {
  if (cost <= 0) return 0;
  if (!perLibrary || perLibrary <= 0) return null;
  return Math.ceil(cost / perLibrary);
};

export function planProfit(
  plans: ReadonlyArray<{ id: string; price: number; active?: boolean }>,
  counts: PlanLibraryCount,
  paidPlanUsdPerMonth: number,
  usdToInr: unknown,
  costNowInr: number = CURRENT_MONTHLY_COST_INR,
): PlanProfit {
  let earnings = 0;
  let paying = 0;
  for (const p of plans) {
    const n = counts.byPlan[p.id] ?? 0;
    const price = Number(p.price) > 0 ? Number(p.price) : 0;
    earnings += price * n;
    if (price > 0) paying += n;
  }
  earnings = Math.round(earnings);
  const cheapest = plans
    .filter((p) => p.active !== false && Number(p.price) > 0)
    .reduce<number | null>(
      (m, p) => (m == null ? Number(p.price) : Math.min(m, Number(p.price))),
      null,
    );
  const perLibrary = paying > 0 ? earnings / paying : cheapest;
  const rate = normalizeUsdToInr(usdToInr);
  const cost = Math.max(0, Math.round(costNowInr));
  const paidCost = Math.round(Math.max(0, paidPlanUsdPerMonth) * rate);
  return {
    earningsMonthly: earnings,
    payingLibraries: paying,
    perLibrary: perLibrary == null ? null : Math.round(perLibrary * 100) / 100,
    costNowInr: cost,
    profitNow: earnings - cost,
    usdToInr: rate,
    paidPlanCostInr: paidCost,
    profitOnPaidPlan: earnings - paidCost,
    breakEvenNow: breakEven(cost, perLibrary),
    breakEvenPaidPlan: breakEven(paidCost, perLibrary),
  };
}

export interface CalculatorProfit {
  /** Real earnings today (plan price × libraries on it now). */
  earningsNow: number;
  /** Average earning per paying library (fallback: cheapest active paid plan). */
  perLibrary: number | null;
  /** perLibrary × calculator libraries. */
  projectedEarnings: number;
  /** Paid plans the calculator inputs need (over a free limit). */
  paidPlans: PaidPlan[];
  costUsd: number;
  costInr: number;
  /** true when a needed plan is usage-only (R2): its cost is not in costInr. */
  hasUsageOnly: boolean;
  profit: number;
  /** Libraries needed to cover costInr (null = no price to divide by). */
  breakEven: number | null;
  usdToInr: number;
}

/**
 * Quick comparison calculator (Plans): earnings and real profit for the calculator inputs.
 * Cost = base monthly price of every paid plan the inputs need (sum), USD → INR.
 */
export function calculatorProfit(
  plans: ReadonlyArray<{ id: string; price: number; active?: boolean }>,
  counts: PlanLibraryCount,
  inputs: EstimateInputs,
  usdToInr: unknown,
  activity: EstimateInputs["activity"] = inputs.activity,
): CalculatorProfit {
  const base = planProfit(plans, counts, 0, usdToInr);
  const paidPlans = getPaidPlans(calculateEstimate(inputs, activity).meters);
  let costUsd = 0;
  let hasUsageOnly = false;
  for (const p of paidPlans) {
    const price = getPaidPlanPrice(p);
    costUsd += price.usdPerMonth;
    if (price.usageOnly) hasUsageOnly = true;
  }
  const costInr = Math.round(costUsd * base.usdToInr);
  const projectedEarnings =
    base.perLibrary == null ? 0 : Math.round(base.perLibrary * inputs.libraries);
  return {
    earningsNow: base.earningsMonthly,
    perLibrary: base.perLibrary,
    projectedEarnings,
    paidPlans,
    costUsd,
    costInr,
    hasUsageOnly,
    profit: projectedEarnings - costInr,
    breakEven: breakEven(costInr, base.perLibrary),
    usdToInr: base.usdToInr,
  };
}
