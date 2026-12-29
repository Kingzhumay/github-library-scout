import { describe, expect, it } from "vitest";
import {
  CURRENT_MONTHLY_COST_INR,
  PAID_PLAN_PRICES,
  PAID_PLAN_PRICE_CHECKED_ON,
  calculateModeRanges,
  createDefaultInputs,
  getPaidPlanForMeter,
  getPaidPlanPrice,
  type MeterId,
} from "@/lib/estimate-calculator";

describe("Step 1.4: paid plan names + official monthly prices", () => {
  it("maps every meter to the plan that removes its limit", () => {
    const map: Record<MeterId, string> = {
      database: "supabasePro",
      bandwidth: "supabasePro",
      monthlyUsers: "supabasePro",
      workerRequests: "workersPaid",
      r2Storage: "r2PayAsYouGo",
      r2Uploads: "r2PayAsYouGo",
      r2Views: "r2PayAsYouGo",
    };
    for (const [id, plan] of Object.entries(map)) {
      expect(getPaidPlanForMeter(id as MeterId)).toBe(plan);
    }
  });

  it("stores official base prices as constants with a checked-on date", () => {
    expect(getPaidPlanPrice("supabasePro").usdPerMonth).toBe(25);
    expect(getPaidPlanPrice("workersPaid").usdPerMonth).toBe(5);
    expect(getPaidPlanPrice("r2PayAsYouGo")).toMatchObject({ usdPerMonth: 0, usageOnly: true });
    for (const p of Object.values(PAID_PLAN_PRICES)) {
      expect(p.source).toMatch(/^https:\/\/(supabase\.com|developers\.cloudflare\.com)\//);
    }
    expect(PAID_PLAN_PRICE_CHECKED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number.isNaN(new Date(PAID_PLAN_PRICE_CHECKED_ON).getTime())).toBe(false);
    expect(CURRENT_MONTHLY_COST_INR).toBe(0);
  });

  it("gives every mode row the paid plan for its first limit", () => {
    const rows = calculateModeRanges(createDefaultInputs());
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row.paidPlan).toBe(getPaidPlanForMeter(row.firstLimit));
    }
  });
});
