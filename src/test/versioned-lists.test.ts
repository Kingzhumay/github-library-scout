import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  hasRowArrays,
  isNum,
  isObjMap,
  isReadyRows,
  isRows,
  isRowsPage,
  loadWithVersionCheck,
  readCopy,
  resetSharedVersions,
  shortHash,
  versionSig,
  cacheKey,
} from "@/lib/version-cache";
import { forgetBranchOrgs, orgOfBranch, rememberBranchOrgs } from "@/lib/versioned-query";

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

const ver = (o: Partial<Record<string, number>> = {}) => ({
  students: 0,
  bookings: 0,
  payments: 0,
  seats: 0,
  shifts: 0,
  fee_plans: 0,
  expenses: 0,
  waitlist: 0,
  announcements: 0,
  ...o,
});

const client = (data: unknown) => ({ rpc: vi.fn(async () => ({ data, error: null })) });

let now = 5_000_000;
beforeEach(() => {
  resetSharedVersions();
  forgetBranchOrgs();
  now += 60_000;
});

type Row = { id: string };
const load = (
  kv: MemKV,
  versions: unknown,
  fetcher: () => Promise<Row[]>,
  extra: Partial<Parameters<typeof loadWithVersionCheck<Row[]>>[0]> = {},
) =>
  loadWithVersionCheck<Row[]>({
    client: client(versions),
    userId: "u1",
    orgId: "o1",
    list: "bookings",
    also: ["payments", "students"],
    sub: "dues:b1:2026-12-30",
    isData: isRows<Row>,
    fetcher,
    now: (now += 10_000),
    kv,
    ...extra,
  });

describe("Step 6.3 lists reading several tables", () => {
  it("versionSig joins the versions in order", () => {
    expect(
      versionSig(ver({ bookings: 4, payments: 9, students: 1 }), [
        "bookings",
        "payments",
        "students",
      ]),
    ).toBe("4.9.1");
  });

  it("uses the phone copy only when every list is unchanged", async () => {
    const kv = new MemKV();
    const fetcher = vi.fn(async () => [{ id: "a" }]);
    expect((await load(kv, ver({ bookings: 2, payments: 3 }), fetcher)).source).toBe("server");
    expect((await load(kv, ver({ bookings: 2, payments: 3 }), fetcher)).source).toBe("phone");
    // A payment changed (main list "bookings" same) → load again.
    expect((await load(kv, ver({ bookings: 2, payments: 4 }), fetcher)).source).toBe("server");
    // A student name changed → load again.
    expect((await load(kv, ver({ bookings: 2, payments: 4, students: 1 }), fetcher)).source).toBe(
      "server",
    );
    // A list it does not read changed → copy still fine.
    expect(
      (await load(kv, ver({ bookings: 2, payments: 4, students: 1, expenses: 7 }), fetcher)).source,
    ).toBe("phone");
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("a single-list copy is not used for a multi-list read of the same key", async () => {
    const kv = new MemKV();
    const fetcher = vi.fn(async () => [{ id: "a" }]);
    await load(kv, ver({ bookings: 1 }), fetcher, { also: [] });
    expect((await load(kv, ver({ bookings: 1 }), fetcher)).source).toBe("server");
  });

  it("keep:false results (e.g. table missing) are never saved", async () => {
    const kv = new MemKV();
    const fetcher = vi.fn(async () => [] as Row[]);
    await load(kv, ver(), fetcher, { keep: (d) => d.length > 0 });
    expect(kv.length).toBe(0);
    expect((await load(kv, ver(), fetcher, { keep: (d) => d.length > 0 })).source).toBe("server");
  });

  it("a copy with a broken sig is removed", () => {
    const kv = new MemKV();
    const key = cacheKey("u1", "o1", "bookings", "x");
    kv.setItem(key, JSON.stringify({ v: 1, version: 1, sig: 5, savedAt: 1, data: [] }));
    expect(readCopy(key, isRows, kv)).toBeNull();
    expect(kv.length).toBe(0);
  });
});

describe("shape checks", () => {
  it("accept good and refuse odd saved data", () => {
    expect(isRows([{ id: 1 }])).toBe(true);
    expect(isRows([1])).toBe(false);
    expect(isRows({})).toBe(false);
    expect(isRowsPage({ rows: [], count: 0 })).toBe(true);
    expect(isRowsPage({ rows: [], count: -1 })).toBe(false);
    expect(isReadyRows({ ready: true, rows: [] })).toBe(true);
    expect(isReadyRows({ rows: [] })).toBe(false);
    expect(isNum(3)).toBe(true);
    expect(isNum("3")).toBe(false);
    expect(isNum(Number.NaN)).toBe(false);
    expect(isObjMap({ a: { x: 1 } })).toBe(true);
    expect(isObjMap({ a: 1 })).toBe(false);
    expect(isObjMap([])).toBe(false);
    const both = hasRowArrays(["a", "b"]);
    expect(both({ a: [], b: [] })).toBe(true);
    expect(both({ a: [] })).toBe(false);
  });

  it("shortHash is stable and differs for different id sets", () => {
    expect(shortHash("a,b,c")).toBe(shortHash("a,b,c"));
    expect(shortHash("a,b,c")).not.toBe(shortHash("a,b,d"));
    expect(shortHash("ab")).not.toBe(shortHash("ba"));
  });
});

describe("branch → library lookup", () => {
  it("remembers branches and forgets on logout", () => {
    expect(orgOfBranch("b1")).toBeNull();
    rememberBranchOrgs([
      { id: "b1", org_id: "o1" },
      { id: "b2", org_id: null },
    ]);
    expect(orgOfBranch("b1")).toBe("o1");
    expect(orgOfBranch("b2")).toBeNull();
    expect(orgOfBranch(undefined)).toBeNull();
    forgetBranchOrgs();
    expect(orgOfBranch("b1")).toBeNull();
  });
});
