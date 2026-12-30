import { describe, expect, it, vi } from "vitest";
import {
  dailyCopyKey,
  edgeCacheUrl,
  istDay,
  loadDailyReport,
  reportViewKey,
  secondsUntilIstMidnight,
  tokenUserId,
} from "@/lib/daily-report";
import { clearVersionCache } from "@/lib/version-cache";

class MemKV {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

type R = { n: number };
const isR = (d: unknown): d is R => typeof (d as R | null)?.n === "number";
const remoteMock = () =>
  vi.fn(async (_fresh: boolean) => ({
    data: { n: 7 } as unknown,
    builtAt: NOW - 1000,
    cached: true,
  }));
// 30 Dec 2026, 10:00 IST
const NOW = Date.UTC(2026, 11, 30, 4, 30);
const BRANCH = "11111111-1111-4111-8111-111111111111";

describe("daily report helpers", () => {
  it("IST day and seconds to IST midnight", () => {
    expect(istDay(NOW)).toBe("2026-12-30");
    expect(istDay(Date.UTC(2026, 11, 30, 18, 31))).toBe("2026-12-31"); // 00:01 IST
    expect(secondsUntilIstMidnight(NOW)).toBe(14 * 3600);
    expect(secondsUntilIstMidnight(Date.UTC(2026, 11, 30, 18, 29, 50))).toBe(60); // min 60 s
  });

  it("view key: same rows = same key, no analytics right = null", () => {
    expect(reportViewKey("owner", null)).toBe("owner");
    expect(reportViewKey("super_admin", null)).toBe("super");
    expect(reportViewKey("staff", { can_view_analytics: false })).toBeNull();
    expect(reportViewKey("staff", null)).toBeNull();
    expect(reportViewKey(null, null)).toBeNull();
    expect(
      reportViewKey("staff", {
        can_view_analytics: true,
        can_collect_fees: true,
        can_view_expenses: false,
      }),
    ).toBe("staff-0010");
  });

  it("cache url has report, branch, day, view and month", () => {
    expect(
      edgeCacheUrl({
        kind: "month",
        branchId: BRANCH,
        day: "2026-12-30",
        view: "owner",
        part: "2026-11",
      }),
    ).toBe(`https://lp-reports.cache/v1/month/${BRANCH}/2026-12-30/owner/2026-11`);
  });

  it("reads the user id from a token, odd tokens = null", () => {
    const b64 = btoa(JSON.stringify({ sub: "u-1" })).replace(/=+$/, "");
    expect(tokenUserId(`x.${b64}.y`)).toBe("u-1");
    expect(tokenUserId("nope")).toBeNull();
    expect(tokenUserId("a.%%%.b")).toBeNull();
  });
});

describe("loadDailyReport", () => {
  const base = (kv: MemKV, over: Partial<Parameters<typeof loadDailyReport<R>>[0]> = {}) => ({
    userId: "u1",
    kind: "analytics" as const,
    branchId: BRANCH,
    now: NOW,
    isData: isR,
    kv,
    direct: vi.fn(async () => ({ n: -1 })),
    remote: vi.fn(async () => ({ data: { n: 7 }, builtAt: NOW - 1000, cached: true })),
    ...over,
  });

  it("first open asks the Worker once, later opens that day use the phone copy", async () => {
    const kv = new MemKV();
    const o = base(kv);
    const a = await loadDailyReport(o);
    expect(a).toEqual({ data: { n: 7 }, builtAt: NOW - 1000, source: "edge" });
    const b = await loadDailyReport({ ...o, now: NOW + 5 * 3600 * 1000 });
    expect(b.source).toBe("phone");
    expect(b.data).toEqual({ n: 7 });
    expect(o.remote).toHaveBeenCalledTimes(1);
    expect(o.direct).not.toHaveBeenCalled();
  });

  it("next IST day = new report", async () => {
    const kv = new MemKV();
    const remote = remoteMock();
    const o = base(kv, { remote });
    await loadDailyReport(o);
    const tomorrow = NOW + 24 * 3600 * 1000;
    remote.mockResolvedValueOnce({ data: { n: 8 }, builtAt: tomorrow, cached: false });
    const r = await loadDailyReport({ ...o, now: tomorrow });
    expect(r).toEqual({ data: { n: 8 }, builtAt: tomorrow, source: "built" });
  });

  it("Refresh skips the phone copy and asks the Worker to build again", async () => {
    const kv = new MemKV();
    const remote = remoteMock();
    const o = base(kv, { remote });
    await loadDailyReport(o);
    remote.mockResolvedValueOnce({ data: { n: 9 }, builtAt: NOW, cached: false });
    const r = await loadDailyReport({ ...o, force: true });
    expect(remote).toHaveBeenLastCalledWith(true);
    expect(r.data).toEqual({ n: 9 });
    expect((await loadDailyReport(o)).data).toEqual({ n: 9 }); // new copy saved
  });

  it("Worker fails, odd answer or other-day report → old direct read, nothing saved", async () => {
    const kv = new MemKV();
    const fail = base(kv, {
      remote: vi.fn(async () => Promise.reject(new Error("LP_NOT_CONFIGURED"))),
    });
    expect((await loadDailyReport(fail)).source).toBe("direct");
    const odd = base(kv, {
      remote: vi.fn(async () => ({ data: { x: 1 }, builtAt: NOW, cached: true })),
    });
    expect((await loadDailyReport(odd)).source).toBe("direct");
    const old = base(kv, {
      remote: vi.fn(async () => ({
        data: { n: 1 },
        builtAt: NOW - 24 * 3600 * 1000,
        cached: true,
      })),
    });
    expect((await loadDailyReport(old)).source).toBe("direct");
    expect(kv.length).toBe(0);
  });

  it("signed out = direct, no Worker call; logout clears the copy", async () => {
    const kv = new MemKV();
    const out = base(kv, { userId: null });
    expect((await loadDailyReport(out)).source).toBe("direct");
    expect(out.remote).not.toHaveBeenCalled();
    const o = base(kv);
    await loadDailyReport(o);
    expect(kv.getItem(dailyCopyKey("u1", "analytics", BRANCH, "2026-12-30"))).not.toBeNull();
    clearVersionCache(kv);
    expect(kv.length).toBe(0);
  });

  it("another login on the same phone never sees the copy", async () => {
    const kv = new MemKV();
    await loadDailyReport(base(kv));
    const other = base(kv, { userId: "u2" });
    expect((await loadDailyReport(other)).source).toBe("edge");
    expect(other.remote).toHaveBeenCalledTimes(1);
  });
});
