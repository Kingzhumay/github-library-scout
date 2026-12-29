import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import {
  DEFAULT_USD_TO_INR,
  getPaidPlanNeed,
  normalizeUsdToInr,
  planProfit,
  readCalculatorInputs,
} from "@/lib/plan-profit";
import {
  calculateMaximumCapacity,
  createDefaultInputs,
  MAX_LIBRARIES,
} from "@/lib/estimate-calculator";
import { PlanProfit } from "@/components/admin/PlanProfit";
import type { PlanRow } from "@/lib/admin-data";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const plans = [
  { id: "a", price: 300, active: true },
  { id: "b", price: 500, active: true },
  { id: "free", price: 0, active: true },
];
const counts = { byPlan: { a: 4, b: 2, free: 3 }, withoutPlan: 1, total: 10 };

describe("Step 3.3: profit maths", () => {
  it("earnings, profit today (₹0 cost), paid-plan cost in ₹ and break-even", () => {
    const p = planProfit(plans, counts, 25, "90");
    expect(p.earningsMonthly).toBe(2200);
    expect(p.payingLibraries).toBe(6);
    expect(p.costNowInr).toBe(0);
    expect(p.profitNow).toBe(2200);
    expect(p.breakEvenNow).toBe(0);
    expect(p.paidPlanCostInr).toBe(2250);
    expect(p.profitOnPaidPlan).toBe(-50);
    // 2250 / (2200 / 6 ≈ 366.67) → 7 libraries
    expect(p.breakEvenPaidPlan).toBe(7);
  });

  it("no paying library: uses the cheapest active paid plan; no price → null", () => {
    const none = { byPlan: { a: 0, b: 0, free: 0 }, withoutPlan: 0, total: 0 };
    expect(planProfit(plans, none, 25, 100).breakEvenPaidPlan).toBe(Math.ceil(2500 / 300));
    expect(planProfit([{ id: "free", price: 0 }], none, 25, 100).breakEvenPaidPlan).toBeNull();
    expect(planProfit(plans, counts, 0, 100, 1000).breakEvenNow).toBe(3);
  });

  it("bad USD→INR rate falls back to the default", () => {
    expect(normalizeUsdToInr("abc")).toBe(DEFAULT_USD_TO_INR);
    expect(normalizeUsdToInr("0")).toBe(DEFAULT_USD_TO_INR);
    expect(normalizeUsdToInr("93.567")).toBe(93.57);
  });

  it("paid plan is needed one library after the calculator's max capacity", () => {
    const inputs = createDefaultInputs({
      libraries: 75,
      students: 6400,
      databaseMB: 0,
      r2StorageGB: 0,
    });
    const cap = calculateMaximumCapacity(inputs).libraries;
    const need = getPaidPlanNeed(inputs);
    expect(need.libraries).toBe(cap >= MAX_LIBRARIES ? null : cap + 1);
    expect(["supabasePro", "workersPaid", "r2PayAsYouGo"]).toContain(need.plan);
    expect(readCalculatorInputs("{bad json")).toEqual(createDefaultInputs());
  });

  it("has profit texts in all three languages", () => {
    for (const loc of [en, hi, hinglish]) {
      expect(Object.keys(loc.planProfit).sort()).toEqual(Object.keys(en.planProfit).sort());
      for (const v of Object.values(loc.planProfit)) expect(v.trim()).not.toBe("");
    }
  });
});

describe("Step 3.3: profit card on Plans", () => {
  it("shows earnings and updates the paid-plan cost when the rate changes", async () => {
    await act(() => i18n.changeLanguage("en"));
    window.localStorage.clear();
    render(<PlanProfit plans={plans as unknown as PlanRow[]} counts={counts} />);
    expect(screen.getByTestId("plan-profit-earnings").textContent).toBe("₹2,200");
    expect(screen.getByTestId("plan-profit-now").textContent).toBe("₹2,200");
    fireEvent.change(screen.getByLabelText("1 USD in ₹ (you can change it)"), {
      target: { value: "100" },
    });
    const cost = screen.getByTestId("plan-profit-paid-cost").textContent ?? "";
    expect(cost === en.estimateCalc.rangePriceUsageOnly || /^₹[\d,]+ \(\$\d+\)$/.test(cost)).toBe(
      true,
    );
    expect(window.localStorage.getItem("plan-profit-usd-inr:v1")).toBe("100");
  });

  it("waits for counts", async () => {
    render(<PlanProfit plans={plans as unknown as PlanRow[]} counts={null} />);
    expect(screen.queryByTestId("plan-profit-earnings")).toBeNull();
  });
});
