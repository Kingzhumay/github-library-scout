import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serveDailyReport, type EdgeCache } from "@/lib/reports.functions";

const BRANCH = "11111111-1111-4111-8111-111111111111";
const NOW = Date.UTC(2026, 11, 30, 4, 30); // 30 Dec 2026, 10:00 IST

/** Fake Supabase: every chain resolves to the answer for its table (+ counts the reads). */
function fakeDb(answers: Record<string, { data?: unknown; error?: unknown; count?: number }>) {
  const reads: string[] = [];
  const db = {
    from(table: string) {
      reads.push(table);
      const res = { data: null, error: null, count: 0, ...answers[table] };
      const chain: Record<string, unknown> = {};
      for (const m of ["select", "eq", "gte", "lte", "is", "limit", "in"]) chain[m] = () => chain;
      chain["maybeSingle"] = () => Promise.resolve(res);
      chain["then"] = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
        Promise.resolve(res).then(ok, bad);
      return chain;
    },
  };
  return { db: db as unknown as SupabaseClient, reads };
}

function fakeCache() {
  const store = new Map<string, string>();
  const cache: EdgeCache = {
    match: vi.fn(async (req: Request) => {
      const v = store.get(req.url);
      return v === undefined ? undefined : new Response(v);
    }),
    put: vi.fn(async (req: Request, res: Response) => {
      store.set(req.url, await res.text());
    }),
  };
  return { cache, store };
}

const owner = {
  branches: { data: { id: BRANCH } },
  profiles: { data: { role: "owner" } },
  staff_permissions: { data: null },
  payments: { data: [{ amount: 800, mode: "cash", paid_on: "2026-12-29" }] },
  expenses: { data: [] },
  students: { data: [] },
  bookings: { data: [] },
};

describe("serveDailyReport (Worker)", () => {
  it("first open builds + caches, second open is a cache hit with only the 3 access reads", async () => {
    const { cache, store } = fakeCache();
    const a = fakeDb(owner);
    const first = await serveDailyReport({
      db: a.db,
      uid: "u1",
      branchId: BRANCH,
      kind: "analytics",
      fresh: false,
      cache,
      now: () => NOW,
    });
    expect(first.cached).toBe(false);
    expect(a.reads.length).toBe(3 + 6);
    expect([...store.keys()]).toEqual([
      `https://lp-reports.cache/v1/analytics/${BRANCH}/2026-12-30/owner`,
    ]);
    const b = fakeDb(owner);
    const second = await serveDailyReport({
      db: b.db,
      uid: "u1",
      branchId: BRANCH,
      kind: "analytics",
      fresh: false,
      cache,
      now: () => NOW + 3600_000,
    });
    expect(second).toEqual({ ...first, cached: true });
    expect(b.reads).toEqual(["branches", "profiles", "staff_permissions"]);
  });

  it("Refresh (fresh) builds again and replaces the cached report", async () => {
    const { cache } = fakeCache();
    const run = (fresh: boolean, t: number) =>
      serveDailyReport({
        db: fakeDb(owner).db,
        uid: "u1",
        branchId: BRANCH,
        kind: "analytics",
        fresh,
        cache,
        now: () => t,
      });
    await run(false, NOW);
    const r = await run(true, NOW + 60_000);
    expect(r.cached).toBe(false);
    expect(r.builtAt).toBe(NOW + 60_000);
    expect((await run(false, NOW + 120_000)).builtAt).toBe(NOW + 60_000);
  });

  it("staff without analytics right, other library, or bad token are refused", async () => {
    const go = (ans: Record<string, { data?: unknown; error?: unknown }>) =>
      serveDailyReport({
        db: fakeDb({ ...owner, ...ans }).db,
        uid: "u1",
        branchId: BRANCH,
        kind: "analytics",
        fresh: false,
        cache: null,
      });
    await expect(
      go({
        profiles: { data: { role: "staff" } },
        staff_permissions: { data: { can_view_analytics: false } },
      }),
    ).rejects.toThrow("LP_FORBIDDEN");
    await expect(go({ branches: { data: null } })).rejects.toThrow("LP_FORBIDDEN");
    await expect(go({ profiles: { error: { message: "JWT expired" } } })).rejects.toThrow(
      "LP_UNAUTHORIZED",
    );
  });

  it("staff report is cached apart from the owner's", async () => {
    const { cache, store } = fakeCache();
    const staff = {
      ...owner,
      profiles: { data: { role: "staff" } },
      staff_permissions: { data: { can_view_analytics: true, can_collect_fees: true } },
    };
    await serveDailyReport({
      db: fakeDb(owner).db,
      uid: "o",
      branchId: BRANCH,
      kind: "analytics",
      fresh: false,
      cache,
      now: () => NOW,
    });
    await serveDailyReport({
      db: fakeDb(staff).db,
      uid: "s",
      branchId: BRANCH,
      kind: "analytics",
      fresh: false,
      cache,
      now: () => NOW,
    });
    expect([...store.keys()].map((k) => k.split("/").pop())).toEqual(["owner", "staff-0010"]);
  });

  it("last-month report is keyed by month; no cache (dev) still works", async () => {
    const r = await serveDailyReport({
      db: fakeDb({
        ...owner,
        payments: { data: [{ amount: 500, mode: "upi" }] },
        seats: { count: 40 },
      }).db,
      uid: "u1",
      branchId: BRANCH,
      kind: "month",
      fresh: false,
      cache: null,
      now: () => NOW,
    });
    expect(r.cached).toBe(false);
    expect((r.data as { seats: number }).seats).toBe(40);
  });
});
