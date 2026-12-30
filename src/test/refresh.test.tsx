import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, QueryObserver, useQuery } from "@tanstack/react-query";
import "@/lib/i18n";
import i18n from "i18next";
import {
  canStartPull,
  isVerticalPull,
  pullOffset,
  pullReady,
  PULL_MAX_PX,
  PULL_TRIGGER_PX,
  refreshNow,
  STALE_MS,
} from "@/lib/refresh";
import { fetchVersions, resetSharedVersions } from "@/lib/version-cache";
import { PullToRefresh, RefreshButton } from "@/components/layout/RefreshControls";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

afterEach(() => resetSharedVersions());

const client = () =>
  new QueryClient({ defaultOptions: { queries: { staleTime: STALE_MS, retry: false } } });

describe("Step 6.5: 5 min fresh rule", () => {
  it("STALE_MS is 5 minutes", () => {
    expect(STALE_MS).toBe(5 * 60 * 1000);
  });
  it("reopening inside 5 min makes no server call", async () => {
    const qc = client();
    const fn = vi.fn(async () => [1]);
    await qc.fetchQuery({ queryKey: ["students", "b1"], queryFn: fn });
    await qc.fetchQuery({ queryKey: ["students", "b1"], queryFn: fn });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("pull gesture maths", () => {
  it("halves the finger move and stops at the max", () => {
    expect(pullOffset(-20)).toBe(0);
    expect(pullOffset(Number.NaN)).toBe(0);
    expect(pullOffset(40)).toBe(20);
    expect(pullOffset(10_000)).toBe(PULL_MAX_PX);
  });
  it("needs a real pull, not a light swipe", () => {
    expect(pullReady(PULL_TRIGGER_PX)).toBe(false);
    expect(pullReady(PULL_TRIGGER_PX * 2)).toBe(true);
  });
  it("starts only at the top, one finger, no dialog, not inside a scrolled box", () => {
    const ok = { scrollY: 0, touches: 1, overlayOpen: false, insideScrolledBox: false };
    expect(canStartPull(ok)).toBe(true);
    expect(canStartPull({ ...ok, scrollY: 5 })).toBe(false);
    expect(canStartPull({ ...ok, touches: 2 })).toBe(false);
    expect(canStartPull({ ...ok, overlayOpen: true })).toBe(false);
    expect(canStartPull({ ...ok, insideScrolledBox: true })).toBe(false);
  });
  it("sideways swipes (tables, chips) are not a pull", () => {
    expect(isVerticalPull(2, 30)).toBe(true);
    expect(isVerticalPull(30, 10)).toBe(false);
    expect(isVerticalPull(0, -30)).toBe(false);
  });
});

describe("refreshNow", () => {
  it("reloads what is on screen now and marks every other page old (no download yet)", async () => {
    const qc = client();
    const onScreen = vi.fn(async () => "a");
    const notOpen = vi.fn(async () => "b");
    const obs = new QueryObserver(qc, { queryKey: ["seats", "b1"], queryFn: onScreen });
    const stop = obs.subscribe(() => {});
    await waitFor(() => expect(onScreen).toHaveBeenCalledTimes(1));
    await qc.fetchQuery({ queryKey: ["expenses", "b1"], queryFn: notOpen });
    expect(await refreshNow(qc)).toBe(true);
    expect(onScreen).toHaveBeenCalledTimes(2);
    expect(notOpen).toHaveBeenCalledTimes(1);
    // Closed page: no download now, but marked old so it loads fresh when it opens next.
    expect(qc.getQueryState(["expenses", "b1"])?.isInvalidated).toBe(true);
    stop();
  });

  it("asks for a NEW version call (does not reuse the 3 s shared one)", async () => {
    const rpc = vi.fn(async () => ({
      data: {
        students: 1,
        bookings: 1,
        payments: 1,
        seats: 1,
        shifts: 1,
        fee_plans: 1,
        expenses: 1,
        waitlist: 1,
        announcements: 1,
      },
      error: null,
    }));
    const now = Date.now();
    await fetchVersions({ rpc }, "o1", now);
    await fetchVersions({ rpc }, "o1", now + 100);
    expect(rpc).toHaveBeenCalledTimes(1);
    await refreshNow(client());
    await fetchVersions({ rpc }, "o1", now + 200);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("returns false when a list on screen fails, and quick double taps share one run", async () => {
    const qc = client();
    let fail = false;
    const fn = vi.fn(async () => {
      if (fail) throw new Error("offline");
      return 1;
    });
    const obs = new QueryObserver(qc, { queryKey: ["dues", "b1"], queryFn: fn });
    const stop = obs.subscribe(() => {});
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    fail = true;
    const a = refreshNow(qc);
    const b = refreshNow(qc);
    expect(a).toBe(b);
    expect(await a).toBe(false);
    expect(fn).toHaveBeenCalledTimes(2);
    stop();
  });
});

function List({ fn }: { fn: () => Promise<string> }) {
  const q = useQuery({ queryKey: ["students", "x"], queryFn: fn });
  return <p>{q.data ?? "…"}</p>;
}

describe("Refresh button + pull-down", () => {
  it("header button loads the open list again at once", async () => {
    await act(() => i18n.changeLanguage("en"));
    const qc = client();
    const fn = vi.fn(async () => "rows");
    render(
      <QueryClientProvider client={qc}>
        <RefreshButton />
        <List fn={fn} />
      </QueryClientProvider>,
    );
    await screen.findByText("rows");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
  });

  it("pulling down at the top refreshes; a short pull does not", async () => {
    await act(() => i18n.changeLanguage("en"));
    const qc = client();
    const fn = vi.fn(async () => "rows");
    render(
      <QueryClientProvider client={qc}>
        <PullToRefresh />
        <List fn={fn} />
      </QueryClientProvider>,
    );
    await screen.findByText("rows");
    const pull = (dy: number) => {
      fireEvent.touchStart(document, { touches: [{ clientX: 10, clientY: 100 }] });
      fireEvent.touchMove(document, { touches: [{ clientX: 10, clientY: 100 + dy / 2 }] });
      fireEvent.touchMove(document, { touches: [{ clientX: 10, clientY: 100 + dy }] });
    };
    pull(40);
    expect(screen.getByText("Pull down to refresh")).toBeInTheDocument();
    fireEvent.touchEnd(document, { touches: [] });
    await new Promise((r) => setTimeout(r, 20));
    expect(fn).toHaveBeenCalledTimes(1);
    pull(PULL_TRIGGER_PX * 2 + 10);
    expect(screen.getByText("Let go to refresh")).toBeInTheDocument();
    fireEvent.touchEnd(document, { touches: [] });
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
  });

  it("no pull while a dialog is open", async () => {
    const qc = client();
    const fn = vi.fn(async () => "rows");
    render(
      <QueryClientProvider client={qc}>
        <PullToRefresh />
        <List fn={fn} />
        <div role="dialog">open</div>
      </QueryClientProvider>,
    );
    await screen.findByText("rows");
    fireEvent.touchStart(document, { touches: [{ clientX: 10, clientY: 100 }] });
    fireEvent.touchMove(document, { touches: [{ clientX: 10, clientY: 400 }] });
    fireEvent.touchEnd(document, { touches: [] });
    await new Promise((r) => setTimeout(r, 20));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("refresh text in all 3 languages", () => {
  it("has every key, none empty", () => {
    const keys = Object.keys(en.refresh);
    for (const loc of [hi, hinglish]) {
      expect(Object.keys(loc.refresh).sort()).toEqual([...keys].sort());
      for (const v of Object.values(loc.refresh)) expect(v.trim()).not.toBe("");
    }
  });
});
