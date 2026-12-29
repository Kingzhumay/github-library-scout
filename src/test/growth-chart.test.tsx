import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { GrowthChartView } from "@/components/admin/GrowthChart";
import {
  formatBuiltAt,
  growthTotals,
  growthWindow,
  type GrowthMonth,
  type GrowthSummary,
} from "@/lib/growth-summary";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

// recharts' ResponsiveContainer needs this; jsdom doesn't have it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const months: GrowthMonth[] = Array.from({ length: 14 }, (_, i) => {
  const y = 2025 + Math.floor((10 + i) / 12);
  const m = ((10 + i) % 12) + 1;
  return {
    month: `${y}-${String(m).padStart(2, "0")}`,
    newLibraries: i % 3,
    left: i === 13 ? 4 : i % 2,
    earnings: 100 * (i + 1),
  };
});
const summary: GrowthSummary = {
  v: 1,
  builtOn: "2026-12-29",
  builtAt: "2026-12-29T17:22:00.000Z",
  months,
};

describe("Step 5.2: growth graph helpers", () => {
  it("window keeps the last N months, all = everything", () => {
    expect(growthWindow(months, 6)).toHaveLength(6);
    expect(growthWindow(months, 6)[5]!.month).toBe("2026-12");
    expect(growthWindow(months, 12)[0]!.month).toBe("2026-01");
    expect(growthWindow(months, "all")).toHaveLength(14);
    expect(growthWindow([], 12)).toEqual([]);
  });

  it("totals add up; net can go negative", () => {
    const t = growthTotals([
      { month: "2026-11", newLibraries: 1, left: 3, earnings: 500 },
      { month: "2026-12", newLibraries: 0, left: 1, earnings: 250 },
    ]);
    expect(t).toEqual({ newLibraries: 1, left: 4, net: -3, earnings: 750 });
  });

  it("last updated is India time; bad value → null", () => {
    expect(formatBuiltAt("2026-12-29T17:22:00.000Z", "en")).toMatch(/29 Dec 2026.*10:52/);
    expect(formatBuiltAt("nope")).toBeNull();
    expect(formatBuiltAt(null)).toBeNull();
  });

  it("text exists in all 3 languages", () => {
    for (const l of [en, hi, hinglish]) {
      expect(Object.keys(l.growthChart).sort()).toEqual(Object.keys(en.growthChart).sort());
    }
  });
});

describe("Step 5.2: growth graph card", () => {
  it("shows last updated, 12-month totals by default, switches range, calls Refresh", async () => {
    await act(() => i18n.changeLanguage("en"));
    const onRefresh = vi.fn();
    render(<GrowthChartView summary={summary} onRefresh={onRefresh} />);
    expect(screen.getByTestId("growth-updated").textContent).toMatch(/Last updated 29 Dec 2026/);
    // last 12 months: i = 2..13
    const last12 = months.slice(-12);
    const earn12 = last12.reduce((s, m) => s + m.earnings, 0);
    expect(screen.getByText(`₹${earn12.toLocaleString("en-IN")}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "6 months" }));
    expect(screen.getByRole("button", { name: "6 months" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    const net6 = growthTotals(months.slice(-6)).net;
    expect(screen.getByText((net6 > 0 ? "+" : "") + net6)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("empty, error, not saved and refreshing states", async () => {
    await act(() => i18n.changeLanguage("en"));
    const { rerender } = render(<GrowthChartView summary={null} onRefresh={() => {}} />);
    expect(screen.getByText(en.growthChart.never)).toBeTruthy();
    expect(screen.getByText(en.growthChart.empty)).toBeTruthy();
    const onRetry = vi.fn();
    rerender(<GrowthChartView summary={null} error onRetry={onRetry} onRefresh={() => {}} />);
    expect(screen.getByText(en.growthChart.loadError)).toBeTruthy();
    rerender(<GrowthChartView summary={summary} notSaved refreshing onRefresh={() => {}} />);
    expect(screen.getByText(en.growthChart.notSaved)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Refresh" }).hasAttribute("disabled")).toBe(true);
  });
});
