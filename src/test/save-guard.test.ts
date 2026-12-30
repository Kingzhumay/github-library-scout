import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

const { toastError, toastDismiss } = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastDismiss: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { error: toastError, dismiss: toastDismiss, success: vi.fn() }),
}));

import {
  isNetworkError,
  SAVE_ERROR_TOAST_ID,
  saveErrorKind,
  showSaveError,
} from "@/lib/save-guard";
import { refreshNow } from "@/lib/refresh";
import {
  freshLoadsActive,
  loadWithVersionCheck,
  resetSharedVersions,
  withFreshLoads,
} from "@/lib/version-cache";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

beforeEach(() => {
  toastError.mockClear();
  toastDismiss.mockClear();
  resetSharedVersions();
});
afterEach(() => vi.useRealTimers());

describe("6.6b: clear save error", () => {
  it("knows internet errors from every browser", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true); // Chrome
    expect(isNetworkError(new TypeError("NetworkError when attempting to fetch resource."))).toBe(
      true,
    ); // Firefox
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true); // Safari
    expect(isNetworkError({ message: "TypeError: fetch failed" })).toBe(true);
    expect(isNetworkError(new Error("LP_LIMIT_SEATS"))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
    expect(saveErrorKind(new Error("boom"))).toBe("failed");
  });

  it("phone offline = internet error, whatever the message", () => {
    const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    expect(saveErrorKind(new Error("boom"))).toBe("offline");
    spy.mockRestore();
  });

  it("one shared toast with Try again that runs the same save", () => {
    const retry = vi.fn();
    vi.spyOn(console, "error").mockImplementation(() => {});
    showSaveError(new TypeError("Failed to fetch"), retry);
    expect(toastError).toHaveBeenCalledTimes(1);
    const [msg, opts] = toastError.mock.calls[0]!;
    expect(msg).toBe(en.saveErr.offline);
    expect(opts.id).toBe(SAVE_ERROR_TOAST_ID);
    expect(opts.description).toBe(en.saveErr.safe);
    expect(opts.action.label).toBe(en.saveErr.retry);
    opts.action.onClick();
    expect(toastDismiss).toHaveBeenCalledWith(SAVE_ERROR_TOAST_ID);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("no retry given = no button, still a clear message", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    showSaveError(new Error("boom"));
    const [msg, opts] = toastError.mock.calls[0]!;
    expect(msg).toBe(en.saveErr.failed);
    expect(opts.action).toBeUndefined();
  });

  it("text in all 3 languages", () => {
    for (const l of [en, hi, hinglish]) {
      for (const k of ["offline", "failed", "safe", "retry"] as const) {
        expect(l.saveErr[k].length).toBeGreaterThan(3);
      }
    }
    expect(hinglish.saveErr.retry).toBe("Dobara try karo");
  });
});

/** Every file under src/ (no tests). */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "test" ? [] : sourceFiles(p);
    return /\.tsx?$/.test(n) ? [p] : [];
  });
}

describe("6.6b: buttons never freeze", () => {
  it("every setBusy(true) is followed by a finally that sets busy back", () => {
    const bad: string[] = [];
    let count = 0;
    for (const f of sourceFiles(join(process.cwd(), "src"))) {
      const src = readFileSync(f, "utf8");
      let i = src.indexOf("setBusy(true)");
      while (i !== -1) {
        count += 1;
        const after = src.slice(i);
        const fin = after.search(/finally\s*\{\s*setBusy\(false\)/);
        const nextBusy = after.indexOf("setBusy(true)", 1);
        if (fin === -1 || (nextBusy !== -1 && nextBusy < fin)) bad.push(f);
        i = src.indexOf("setBusy(true)", i + 1);
      }
    }
    expect(count).toBeGreaterThanOrEqual(50);
    expect(bad).toEqual([]);
  });
});

describe("Refresh fixes (30 Dec)", () => {
  it("Refresh skips the phone copy and downloads from the server", async () => {
    const kv = new Map<string, string>();
    const store = {
      get length() {
        return kv.size;
      },
      key: (i: number) => [...kv.keys()][i] ?? null,
      getItem: (k: string) => kv.get(k) ?? null,
      setItem: (k: string, v: string) => void kv.set(k, v),
      removeItem: (k: string) => void kv.delete(k),
    };
    const versions = {
      students: 4,
      bookings: 0,
      payments: 0,
      seats: 0,
      shifts: 0,
      fee_plans: 0,
      expenses: 0,
      waitlist: 0,
      announcements: 0,
    };
    const client = { rpc: vi.fn(async () => ({ data: versions, error: null })) };
    const isData = (d: unknown): d is string[] => Array.isArray(d);
    const fetcher = vi.fn(async () => ["fresh"]);
    let now = 5_000_000;
    const load = () =>
      loadWithVersionCheck({
        client,
        userId: "u1",
        orgId: "o1",
        list: "students",
        sub: "x",
        isData,
        fetcher,
        now: (now += 10_000),
        kv: store,
      });
    await load(); // first open: server, copy saved
    expect((await load()).source).toBe("phone"); // same version: phone copy
    expect(fetcher).toHaveBeenCalledTimes(1);
    const r = await withFreshLoads(load); // Refresh: server even with same version
    expect(r.source).toBe("server");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(freshLoadsActive()).toBe(false);
    expect((await load()).source).toBe("phone"); // normal open again uses the copy
  });

  it("a Refresh that hangs stops after the time limit (spinner never stuck)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let calls = 0;
    const obs = new QueryObserver(qc, {
      queryKey: ["slow"],
      queryFn: () => {
        calls += 1;
        return calls === 1 ? Promise.resolve(1) : new Promise<number>(() => {});
      },
    });
    const stop = obs.subscribe(() => {});
    await vi.waitFor(() => expect(calls).toBe(1));
    await vi.waitFor(() => expect(qc.getQueryState(["slow"])?.status).toBe("success"));
    expect(await refreshNow(qc, 30)).toBe(false);
    stop();
  });
});
