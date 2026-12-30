import { afterEach, describe, expect, it } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/lib/i18n";
import i18n from "i18next";
import { formatLastUpdated, lastUpdatedAt } from "@/lib/offline-status";
import { OfflineBar } from "@/components/layout/OfflineBar";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const q = (at: number, observers = 0) => ({
  state: { dataUpdatedAt: at } as never,
  getObserversCount: () => observers,
});

function setOnline(v: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => v });
  window.dispatchEvent(new Event(v ? "online" : "offline"));
}

afterEach(() => {
  act(() => setOnline(true));
  void i18n.changeLanguage("en");
});

// 30 Dec 2026, 16:05 IST = 10:35 UTC
const T = Date.UTC(2026, 11, 30, 10, 35);

describe("Step 6.6a: last updated time", () => {
  it("uses the newest list on screen, not an older or hidden one", () => {
    expect(lastUpdatedAt([q(T - 9000, 1), q(T, 0), q(T - 5000, 2)])).toBe(T - 5000);
  });
  it("falls back to any loaded list when none is on screen", () => {
    expect(lastUpdatedAt([q(T - 1000), q(T)])).toBe(T);
  });
  it("nothing loaded → null", () => {
    expect(lastUpdatedAt([])).toBeNull();
    expect(lastUpdatedAt([q(0, 1), q(Number.NaN, 1)])).toBeNull();
  });
  it("same IST day → time only, India time", () => {
    const s = formatLastUpdated(T, T + 60_000, "en")!;
    expect(s).toMatch(/4:05/);
    expect(s).not.toMatch(/Dec/);
  });
  it("older IST day → date + time", () => {
    const s = formatLastUpdated(T, T + 86_400_000, "en")!;
    expect(s).toMatch(/30/);
    expect(s).toMatch(/Dec/);
    expect(s).toMatch(/4:05/);
  });
  it("just after midnight IST counts as a new day", () => {
    // 23:50 IST on 30 Dec vs 00:10 IST on 31 Dec
    const late = Date.UTC(2026, 11, 30, 18, 20);
    expect(formatLastUpdated(late, late + 20 * 60_000, "en")).toMatch(/Dec/);
  });
  it("bad time → null", () => {
    expect(formatLastUpdated(null)).toBeNull();
    expect(formatLastUpdated(0)).toBeNull();
    expect(formatLastUpdated(Number.NaN)).toBeNull();
  });
});

describe("Step 6.6a: OfflineBar", () => {
  function renderBar(qc = new QueryClient()) {
    return render(
      <QueryClientProvider client={qc}>
        <OfflineBar />
      </QueryClientProvider>,
    );
  }
  it("shows nothing while online", () => {
    setOnline(true);
    renderBar();
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("shows 'Offline, last updated …' when the net goes, hides when it is back", () => {
    setOnline(true);
    const qc = new QueryClient();
    qc.setQueryData(["students", "b1"], [1], { updatedAt: Date.now() });
    renderBar(qc);
    act(() => setOnline(false));
    expect(screen.getByRole("status").textContent).toMatch(/^Offline, last updated .+/);
    act(() => setOnline(true));
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("nothing loaded yet → just 'Offline'", () => {
    setOnline(false);
    renderBar();
    expect(screen.getByRole("status").textContent).toBe("Offline");
  });
  it("text exists in all 3 languages", () => {
    for (const l of [en, hi, hinglish]) {
      expect(l.offlineBar.label).toContain("{{time}}");
      expect(l.offlineBar.noTime.length).toBeGreaterThan(0);
    }
  });
});
