import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { useState } from "react";
import { planPricePreview } from "@/lib/plan-compare";
import { PricePreview } from "@/components/admin/PlanPricePreview";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

describe("Step 3.2: price preview maths", () => {
  it("old vs new price, month / year earnings and change for X libraries", () => {
    expect(planPricePreview(299, "399", "10")).toEqual({
      oldPrice: 299,
      newPrice: 399,
      libraries: 10,
      oldMonthly: 2990,
      newMonthly: 3990,
      newYearly: 47880,
      monthlyChange: 1000,
    });
  });

  it("new plan has no old price; bad input counts as 0", () => {
    const p = planPricePreview(null, "abc", "-5");
    expect(p).toMatchObject({ oldPrice: null, oldMonthly: null, monthlyChange: null });
    expect(p.newMonthly).toBe(0);
    expect(planPricePreview(100, "", "3").monthlyChange).toBe(-300);
  });

  it("has preview texts in all three languages", () => {
    for (const loc of [en, hi, hinglish]) {
      for (const v of Object.values(loc.planPreview)) expect(v.trim()).not.toBe("");
    }
  });
});

function Harness({ oldPrice, price }: { oldPrice: number | null; price: string }) {
  const [x, setX] = useState("4");
  return (
    <PricePreview oldPrice={oldPrice} newPrice={price} libraries={x} onLibrariesChange={setX} />
  );
}

describe("Step 3.2: preview in the edit popup", () => {
  it("defaults X, updates earnings when X changes, shows the change", async () => {
    await act(() => i18n.changeLanguage("en"));
    render(<Harness oldPrice={500} price="600" />);
    expect(screen.getByTestId("plan-preview-monthly").textContent).toBe("₹2,400");
    expect(screen.getByTestId("plan-preview-yearly").textContent).toBe("₹28,800");
    expect(screen.getByTestId("plan-preview-change").textContent).toBe(
      "₹400 more per month than now",
    );
    fireEvent.change(screen.getByLabelText("Libraries on this plan (X)"), {
      target: { value: "10" },
    });
    expect(screen.getByTestId("plan-preview-monthly").textContent).toBe("₹6,000");
    expect(screen.getByText("Old price / month")).toBeInTheDocument();
  });

  it("new plan: no old price and no change line", async () => {
    await act(() => i18n.changeLanguage("hinglish"));
    render(<Harness oldPrice={null} price="250" />);
    expect(screen.queryByText("Purana price / mahina")).toBeNull();
    expect(screen.queryByTestId("plan-preview-change")).toBeNull();
    expect(screen.getByText("Kamai ka preview")).toBeInTheDocument();
    await act(() => i18n.changeLanguage("en"));
  });
});
