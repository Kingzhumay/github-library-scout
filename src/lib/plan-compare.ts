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
