import { describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { countLibrariesPerPlan } from "@/lib/plan-compare";
import { PlansComparison } from "@/components/admin/PlansComparison";
import type { PlanRow } from "@/lib/admin-data";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const plans: PlanRow[] = [
  {
    id: "basic",
    name: "Basic",
    price: 299,
    max_seats: 50,
    max_branches: 1,
    max_shifts: 2,
    active: true,
    features: { staff: false, expenses: true },
  },
  {
    id: "pro",
    name: "Pro",
    price: 1499,
    max_seats: 200,
    max_branches: 3,
    max_shifts: 4,
    active: false,
    features: { staff: true, expenses: true, backup_restore: true },
  },
];

describe("Step 3.1: library count per plan", () => {
  it("counts libraries per plan; no plan / unknown plan go to withoutPlan", () => {
    const orgs = [
      { plan_id: "basic" },
      { plan_id: "basic" },
      { plan_id: "pro" },
      { plan_id: null },
      { plan_id: "deleted-plan" },
    ];
    expect(countLibrariesPerPlan(orgs, plans)).toEqual({
      byPlan: { basic: 2, pro: 1 },
      withoutPlan: 2,
      total: 5,
    });
    expect(countLibrariesPerPlan([], plans)).toEqual({
      byPlan: { basic: 0, pro: 0 },
      withoutPlan: 0,
      total: 0,
    });
  });

  it("has comparison texts in all three languages", () => {
    for (const loc of [en, hi, hinglish]) {
      for (const v of Object.values(loc.planCompare)) expect(v.trim()).not.toBe("");
    }
  });
});

describe("Step 3.1: comparison table", () => {
  it("shows plans side by side with price, duration, limits, features and libraries", async () => {
    await act(() => i18n.changeLanguage("en"));
    render(
      <PlansComparison
        plans={plans}
        counts={{ byPlan: { basic: 2, pro: 1 }, withoutPlan: 2, total: 5 }}
      />,
    );
    const table = screen.getByTestId("plans-comparison");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["Plan", "Basic", "Pro(Hidden)"]);
    const row = (name: string) =>
      within(table).getByRole("rowheader", { name }).closest("tr")!.querySelectorAll("td");
    expect([...row("Price")].map((c) => c.textContent)).toEqual(["₹299", "₹1,499"]);
    expect([...row("Duration")].map((c) => c.textContent)).toEqual(["Monthly", "Monthly"]);
    expect([...row("Seats")].map((c) => c.textContent)).toEqual(["50", "200"]);
    expect([...row("Libraries now")].map((c) => c.textContent)).toEqual(["2", "1"]);
    expect(within(row("Staff logins")[0]!).getByLabelText("not included")).toBeInTheDocument();
    expect(within(row("Staff logins")[1]!).getByLabelText("included")).toBeInTheDocument();
    expect(screen.getByTestId("plans-comparison-total").textContent).toBe(
      "5 libraries in total · 2 without a plan",
    );
  });

  it("shows … while counts load, and Hinglish text", async () => {
    await act(() => i18n.changeLanguage("hinglish"));
    render(<PlansComparison plans={plans} counts={null} />);
    expect(screen.getByText("Plans compare karo")).toBeInTheDocument();
    const cells = within(screen.getByTestId("plans-comparison"))
      .getByRole("rowheader", { name: "Abhi libraries" })
      .closest("tr")!
      .querySelectorAll("td");
    expect([...cells].map((c) => c.textContent)).toEqual(["…", "…"]);
    expect(screen.queryByTestId("plans-comparison-total")).toBeNull();
    await act(() => i18n.changeLanguage("en"));
  });
});
