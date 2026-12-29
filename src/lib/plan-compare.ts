/**
 * Step 3.1: plans comparison. Pure maths in the browser, no network.
 */
export interface PlanLibraryCount {
  /** plan id → libraries on that plan now (live, not in recycle bin). */
  byPlan: Record<string, number>;
  /** Libraries with no plan or a plan id that no longer exists. */
  withoutPlan: number;
  total: number;
}

export function countLibrariesPerPlan(
  orgs: ReadonlyArray<{ plan_id: string | null }>,
  plans: ReadonlyArray<{ id: string }>,
): PlanLibraryCount {
  const byPlan: Record<string, number> = Object.fromEntries(plans.map((p) => [p.id, 0]));
  let withoutPlan = 0;
  for (const o of orgs) {
    if (o.plan_id && o.plan_id in byPlan) byPlan[o.plan_id] = (byPlan[o.plan_id] ?? 0) + 1;
    else withoutPlan += 1;
  }
  return { byPlan, withoutPlan, total: orgs.length };
}

export interface PlanPricePreview {
  oldPrice: number | null;
  newPrice: number;
  libraries: number;
  oldMonthly: number | null;
  newMonthly: number;
  newYearly: number;
  /** newMonthly − oldMonthly (null for a new plan). */
  monthlyChange: number | null;
}

const safeNum = (n: unknown, max: number) => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0;
};

/** Step 3.2: old vs new price and earnings per month / year for X libraries. */
export function planPricePreview(
  oldPrice: number | null,
  newPrice: unknown,
  libraries: unknown,
): PlanPricePreview {
  const n = Math.round(safeNum(libraries, 100_000));
  const price = Math.round(safeNum(newPrice, 10_000_000) * 100) / 100;
  const newMonthly = Math.round(price * n);
  const oldMonthly = oldPrice == null ? null : Math.round(safeNum(oldPrice, 10_000_000) * n);
  return {
    oldPrice: oldPrice == null ? null : safeNum(oldPrice, 10_000_000),
    newPrice: price,
    libraries: n,
    oldMonthly,
    newMonthly,
    newYearly: newMonthly * 12,
    monthlyChange: oldMonthly == null ? null : newMonthly - oldMonthly,
  };
}
