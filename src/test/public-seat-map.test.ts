import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { EdgeCache } from "@/lib/reports.functions";
import { servePublicSeatMap } from "@/lib/seat-map.functions";
import {
  allShiftsMask,
  seatCounts,
  seatFreeFor,
  seatMapCacheUrl,
  toPublicSeatMap,
  type RawSeatMap,
} from "@/lib/seat-map-helpers";

const BRANCH = "11111111-1111-4111-8111-111111111111";
const NOW = Date.UTC(2027, 0, 2, 4, 30); // 2 Jan 2027, 10:00 IST
const TODAY = "2027-01-02";

const RAW: RawSeatMap = {
  branch_id: BRANCH,
  branch_name: "Main Branch",
  library_name: "Test Library",
  today: TODAY,
  shifts: [
    { bit: 1, name: "Morning", start: "06:00", end: "12:00" },
    { bit: 2, name: "Evening", start: "12:00", end: "18:00" },
  ],
  seats: [
    { id: "s1", seat_no: "A1", taken: 0 },
    { id: "s2", seat_no: "A2", taken: 1 },
    { id: "s3", seat_no: "A3", taken: 3 },
  ],
};
const LIVE = { suspended: false, plan_expiry: "2027-03-01" };

function fakeAdmin(opts: {
  rpc?: { data?: unknown; error?: { message: string } | null };
  org?: unknown;
  orgError?: { code?: string; message?: string } | null;
}) {
  const calls: string[] = [];
  const db = {
    rpc: vi.fn(async (name: string) => {
      calls.push(`rpc:${name}`);
      return { data: RAW, error: null, ...opts.rpc };
    }),
    from(table: string) {
      calls.push(table);
      const chain: Record<string, unknown> = {};
      chain["select"] = () => chain;
      chain["eq"] = () => chain;
      chain["maybeSingle"] = async () => ({
        data: opts.orgError ? null : { org: opts.org === undefined ? LIVE : opts.org },
        error: opts.orgError ?? null,
      });
      return chain;
    },
  };
  return { admin: async () => db as unknown as SupabaseClient, calls };
}

function fakeCache() {
  const store = new Map<string, string>();
  const cache: EdgeCache = {
    match: vi.fn(async (req: Request) => {
      const v = store.get(req.url);
      return v === undefined ? undefined : new Response(v);
    }),
    put: vi.fn(async (req: Request, res: Response) => {
      expect(res.headers.get("cache-control")).toBe("public, max-age=60");
      store.set(req.url, await res.text());
    }),
  };
  return { cache, store };
}

describe("public seat map helpers (9.1a)", () => {
  it("keeps only public fields, no names and no student ids", () => {
    const m = toPublicSeatMap(RAW, LIVE, TODAY);
    expect(m.open).toBe(true);
    if (!m.open) return;
    expect(m.seats).toEqual([
      { id: "s1", no: "A1", taken: 0 },
      { id: "s2", no: "A2", taken: 1 },
      { id: "s3", no: "A3", taken: 3 },
    ]);
    expect(JSON.stringify(m)).not.toMatch(/student|phone|booking/i);
  });

  it("closed library (suspended / plan over) sends no seat list", () => {
    const s = toPublicSeatMap(RAW, { suspended: true, plan_expiry: "2027-03-01" }, TODAY);
    expect(s).toMatchObject({ open: false, closed: "suspended", library: "Test Library" });
    expect("seats" in s).toBe(false);
    expect(toPublicSeatMap(RAW, { plan_expiry: "2027-01-01" }, TODAY)).toMatchObject({
      open: false,
      closed: "expired",
    });
    // 8.8b: suspended but "Student app" kept on + plan active = map stays open.
    expect(
      toPublicSeatMap(RAW, { ...LIVE, suspended: true, suspend_keep_on: ["student_app"] }, TODAY)
        .open,
    ).toBe(true);
  });

  it("free / occupied per shift with shift bits", () => {
    const m = toPublicSeatMap(RAW, LIVE, TODAY);
    if (!m.open) throw new Error("open");
    const day = allShiftsMask(m.shifts);
    expect(day).toBe(3);
    expect(seatCounts(m.seats, 1)).toEqual({ free: 1, taken: 2 });
    expect(seatCounts(m.seats, 2)).toEqual({ free: 2, taken: 1 });
    expect(seatCounts(m.seats, day)).toEqual({ free: 1, taken: 2 });
    expect(seatFreeFor({ taken: 0 }, 0)).toBe(true);
    expect(seatFreeFor({ taken: 4 }, 0)).toBe(false);
  });

  it("broken values become safe defaults", () => {
    const m = toPublicSeatMap({ shifts: [{ bit: "x" }], seats: [{ seat_no: 5 }] }, LIVE, TODAY);
    expect(m).toMatchObject({ open: true, today: TODAY, shifts: [], seats: [] });
  });
});

describe("servePublicSeatMap (9.1a Worker + 1 min cache)", () => {
  it("miss = 2 Supabase reads, then served from cache for the next scans", async () => {
    const { admin, calls } = fakeAdmin({});
    const { cache, store } = fakeCache();
    const beforeMiss = vi.fn(async () => {});
    const a = await servePublicSeatMap({
      branchId: BRANCH,
      cache,
      admin,
      beforeMiss,
      now: () => NOW,
    });
    expect(a.cached).toBe(false);
    expect(a.map.open).toBe(true);
    expect(calls).toEqual(["rpc:lp_seat_map", "branches"]);
    expect(store.has(seatMapCacheUrl(BRANCH))).toBe(true);

    const b = await servePublicSeatMap({
      branchId: BRANCH,
      cache,
      admin,
      beforeMiss,
      now: () => NOW,
    });
    expect(b).toMatchObject({ cached: true, builtAt: NOW });
    expect(calls.length).toBe(2); // no new Supabase read
    expect(beforeMiss).toHaveBeenCalledTimes(1); // cache hits are never rate limited
  });

  it("unknown library: LP_NOT_FOUND, and that answer is cached too", async () => {
    const { admin, calls } = fakeAdmin({ rpc: { data: null, error: { message: "LP_NOT_FOUND" } } });
    const { cache } = fakeCache();
    await expect(servePublicSeatMap({ branchId: BRANCH, cache, admin })).rejects.toThrow(
      "LP_NOT_FOUND",
    );
    await expect(servePublicSeatMap({ branchId: BRANCH, cache, admin })).rejects.toThrow(
      "LP_NOT_FOUND",
    );
    expect(calls.length).toBe(2);
  });

  it("rate limit runs before Supabase on a miss", async () => {
    const { admin, calls } = fakeAdmin({});
    await expect(
      servePublicSeatMap({
        branchId: BRANCH,
        cache: null,
        admin,
        beforeMiss: async () => {
          throw new Error("LP_RATE_LIMITED:60");
        },
      }),
    ).rejects.toThrow("LP_RATE_LIMITED");
    expect(calls).toEqual([]);
  });

  it("before the 8.8a SQL (no suspend_keep_on column) it reads again without it", async () => {
    let first = true;
    const reads: string[] = [];
    const db = {
      rpc: async () => ({ data: RAW, error: null }),
      from() {
        const chain: Record<string, unknown> = {};
        chain["select"] = (cols: string) => {
          reads.push(cols);
          return chain;
        };
        chain["eq"] = () => chain;
        chain["maybeSingle"] = async () => {
          if (first) {
            first = false;
            return { data: null, error: { code: "42703", message: "column suspend_keep_on" } };
          }
          return { data: { org: { suspended: true, plan_expiry: "2027-03-01" } }, error: null };
        };
        return chain;
      },
    };
    const r = await servePublicSeatMap({
      branchId: BRANCH,
      cache: null,
      admin: async () => db as unknown as SupabaseClient,
      now: () => NOW,
    });
    expect(r.map).toMatchObject({ open: false, closed: "suspended" });
    expect(reads).toHaveLength(2);
    expect(reads[1]).not.toContain("suspend_keep_on");
  });

  it("other database errors: LP_SEAT_MAP_FAILED and nothing cached", async () => {
    const { admin } = fakeAdmin({ rpc: { data: null, error: { message: "boom" } } });
    const { cache, store } = fakeCache();
    await expect(servePublicSeatMap({ branchId: BRANCH, cache, admin })).rejects.toThrow(
      "LP_SEAT_MAP_FAILED",
    );
    expect(store.size).toBe(0);
  });
});
