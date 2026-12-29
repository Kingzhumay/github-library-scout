import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/lib/i18n";
import i18n from "i18next";
import { alertLevel, getUsageAlert } from "@/lib/usage-alerts";
import { FREE_DB_BYTES, type Meter, type UsageMeters } from "@/lib/usage-meters";
import { UsageAlertBanner } from "@/components/admin/UsageAlertBanner";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

const meter = (id: Meter["id"], used: number, limit: number): Meter => ({
  id,
  used,
  limit,
  unit: "count",
  reset: "daily_utc",
  resetAt: null,
});

const meters = (sb: Meter[], cf: Meter[]): UsageMeters => ({
  supabase: { status: "ok", meters: sb },
  cloudflare: { status: "ok", meters: cf },
  checkedAt: "2026-12-29T10:00:00Z",
});

describe("Step 2.1: usage alert logic", () => {
  it("70% = amber, 90% = red, below = none", () => {
    expect(alertLevel(69)).toBeNull();
    expect(alertLevel(70)).toBe("amber");
    expect(alertLevel(89)).toBe("amber");
    expect(alertLevel(90)).toBe("red");
    expect(alertLevel(Number.NaN)).toBeNull();
  });

  it("returns null when nothing is loaded or nothing crossed 70%", () => {
    expect(getUsageAlert({})).toBeNull();
    expect(getUsageAlert({ dbBytes: FREE_DB_BYTES * 0.5, meters: meters([], []) })).toBeNull();
  });

  it("picks the highest level, sorts by %, skips meters without a limit and failed sources", () => {
    const a = getUsageAlert({
      dbBytes: FREE_DB_BYTES * 0.75,
      meters: {
        supabase: { status: "ok", meters: [meter("sb_mau", 46_000, 50_000)] },
        cloudflare: { status: "error", code: "x" },
        checkedAt: "",
      },
    });
    expect(a?.level).toBe("red");
    expect(a?.items.map((i) => [i.id, i.pct])).toEqual([
      ["sb_mau", 92],
      ["db", 75],
    ]);
    const b = getUsageAlert({
      meters: meters([], [meter("cf_cpu_errors", 50, 0), meter("cf_requests", 71_000, 100_000)]),
    });
    expect(b).toEqual({ level: "amber", items: [{ id: "cf_requests", pct: 71, level: "amber" }] });
  });

  it("has banner texts in all three languages", () => {
    for (const loc of [en, hi, hinglish]) {
      for (const v of Object.values(loc.usageAlert)) expect(v.trim()).not.toBe("");
    }
  });
});

describe("Step 2.1: dashboard banner", () => {
  const setup = (data: { usage?: unknown; live?: UsageMeters }) => {
    const client = new QueryClient();
    if (data.usage !== undefined) client.setQueryData(["platform-usage"], data.usage);
    if (data.live) client.setQueryData(["platform-usage-meters"], data.live);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    render(
      <QueryClientProvider client={client}>
        <UsageAlertBanner />
      </QueryClientProvider>,
    );
    return fetchSpy;
  };

  it("shows nothing and makes no call when meters are not loaded", async () => {
    await act(() => i18n.changeLanguage("en"));
    const spy = setup({});
    expect(screen.queryByTestId("usage-alert-banner")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("shows amber at 70%+ and red at 90%+ from cached data", async () => {
    await act(() => i18n.changeLanguage("en"));
    const spy = setup({
      usage: { db_bytes: FREE_DB_BYTES * 0.8, libraries: 1, students: 1 },
      live: meters([], [meter("cf_requests", 95_000, 100_000)]),
    });
    const banner = screen.getByTestId("usage-alert-banner");
    expect(banner.dataset["level"]).toBe("red");
    expect(banner.textContent).toContain("Worker requests today 95%");
    expect(banner.textContent).toContain("80%");
    expect(screen.getByRole("link", { name: "Open Free plan usage" })).toHaveAttribute(
      "href",
      "/admin/settings",
    );
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("amber only when the top meter is below 90%", async () => {
    await act(() => i18n.changeLanguage("hinglish"));
    setup({ usage: { db_bytes: FREE_DB_BYTES * 0.72 } });
    const banner = screen.getByTestId("usage-alert-banner");
    expect(banner.dataset["level"]).toBe("amber");
    expect(banner.textContent).toContain("Free plan ka usage 70% paar");
    await act(() => i18n.changeLanguage("en"));
  });
});
