import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  VC_MAX_ENTRIES,
  VC_PREFIX,
  VERSION_SHARE_MS,
  cacheKey,
  canUseCopy,
  clearVersionCache,
  fetchVersions,
  loadWithVersionCheck,
  parseVersions,
  readCopy,
  resetSharedVersions,
  writeCopy,
} from "@/lib/version-cache";
import { isStudentPage, type StudentPage } from "@/lib/student-queries";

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

const v = (students: number) => ({
  students,
  bookings: 0,
  payments: 0,
  seats: 0,
  shifts: 0,
  fee_plans: 0,
  expenses: 0,
  waitlist: 0,
  announcements: 0,
});

const page = (n: number): StudentPage => ({
  rows: Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    branch_id: "b1",
    name: `Student ${i}`,
    phone: null,
    address: null,
    target_exam: null,
    photo_path: null,
    thumb_path: null,
    joined_on: "2026-12-01",
    status: "active" as const,
    deleted_at: null,
  })),
  count: n,
});

function client(result: { data?: unknown; error?: { code?: string; message?: string } | null }) {
  return {
    rpc: vi.fn(async () => ({ data: result.data ?? null, error: result.error ?? null })),
  };
}

let now = 1_000_000;
beforeEach(() => {
  resetSharedVersions();
  now += 60_000; // never share a version call between tests
});

const run = (
  kv: MemKV,
  c: ReturnType<typeof client>,
  fetcher: () => Promise<StudentPage>,
  extra: { cacheable?: boolean; userId?: string | null } = {},
) =>
  loadWithVersionCheck({
    client: c,
    userId: extra.userId === undefined ? "u1" : extra.userId,
    orgId: "o1",
    list: "students",
    sub: "b1:active:0",
    cacheable: extra.cacheable,
    isData: isStudentPage,
    fetcher,
    now,
    kv,
  });

describe("parseVersions / canUseCopy", () => {
  it("reads good versions, odd values mean full reload", () => {
    expect(parseVersions(v(3))).toEqual(v(3));
    expect(parseVersions(null)).toBeNull();
    expect(parseVersions([1, 2])).toBeNull();
    expect(parseVersions({ ...v(1), students: -1 })).toBeNull();
    expect(parseVersions({ ...v(1), students: 1.5 })).toBeNull();
    expect(parseVersions({ ...v(1), students: "2" })).toBeNull();
    const { waitlist: _w, ...missing } = v(1);
    expect(parseVersions(missing)).toBeNull();
  });
  it("only the exact same number uses the phone copy", () => {
    expect(canUseCopy(4, 4)).toBe(true);
    expect(canUseCopy(4, 5)).toBe(false);
    expect(canUseCopy(5, 4)).toBe(false);
    expect(canUseCopy(null, 4)).toBe(false);
    expect(canUseCopy(4, null)).toBe(false);
  });
});

describe("loadWithVersionCheck", () => {
  it("first open downloads and saves; same version again = phone copy, no download", async () => {
    const kv = new MemKV();
    const fetcher = vi.fn(async () => page(3));
    const c = client({ data: v(7) });
    const a = await run(kv, c, fetcher);
    expect(a).toMatchObject({ source: "server", check: "ok" });
    now += VERSION_SHARE_MS + 1;
    const b = await run(kv, c, fetcher);
    expect(b.source).toBe("phone");
    expect(b.data).toEqual(page(3));
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(c.rpc).toHaveBeenCalledTimes(2);
    expect(c.rpc).toHaveBeenCalledWith("lp_library_versions", { p_org: "o1" });
  });

  it("higher version downloads again and saves the new version", async () => {
    const kv = new MemKV();
    await run(kv, client({ data: v(1) }), async () => page(1));
    now += VERSION_SHARE_MS + 1;
    const fetcher = vi.fn(async () => page(2));
    const r = await run(kv, client({ data: v(2) }), fetcher);
    expect(r.source).toBe("server");
    expect(r.data.count).toBe(2);
    expect(
      readCopy(cacheKey("u1", "o1", "students", "b1:active:0"), isStudentPage, kv)?.version,
    ).toBe(2);
  });

  it("migration not run = always download, nothing saved, check 'missing'", async () => {
    const kv = new MemKV();
    const fetcher = vi.fn(async () => page(1));
    const c = client({ error: { code: "PGRST202", message: "not found" } });
    const r = await run(kv, c, fetcher);
    expect(r).toMatchObject({ source: "server", check: "missing" });
    expect(kv.length).toBe(0);
  });

  it("failed or odd version call = full reload, phone copy not used", async () => {
    const kv = new MemKV();
    await run(kv, client({ data: v(1) }), async () => page(1));
    now += VERSION_SHARE_MS + 1;
    const fetcher = vi.fn(async () => page(5));
    const bad = await run(kv, client({ data: { students: "x" } }), fetcher);
    expect(bad).toMatchObject({ source: "server", check: "error" });
    now += VERSION_SHARE_MS + 1;
    const throws = {
      rpc: vi.fn(async () => {
        throw new Error("offline");
      }),
    };
    const off = await run(kv, throws, fetcher);
    expect(off).toMatchObject({ source: "server", check: "error" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("searches and signed-out are never saved", async () => {
    const kv = new MemKV();
    await run(kv, client({ data: v(1) }), async () => page(1), { cacheable: false });
    now += VERSION_SHARE_MS + 1;
    await run(kv, client({ data: v(1) }), async () => page(1), { userId: null });
    expect(kv.length).toBe(0);
  });

  it("a broken phone copy is thrown away and downloaded again", async () => {
    const kv = new MemKV();
    const key = cacheKey("u1", "o1", "students", "b1:active:0");
    kv.setItem(key, JSON.stringify({ v: 1, version: 1, savedAt: 1, data: { rows: "nope" } }));
    const fetcher = vi.fn(async () => page(1));
    const r = await run(kv, client({ data: v(1) }), fetcher);
    expect(r.source).toBe("server");
    expect(fetcher).toHaveBeenCalledTimes(1);
    kv.setItem(key, "{not json");
    expect(readCopy(key, isStudentPage, kv)).toBeNull();
    expect(kv.getItem(key)).toBeNull();
  });
});

describe("shared version call", () => {
  it("lists opening together share one call", async () => {
    const c = client({ data: v(1) });
    await Promise.all([fetchVersions(c, "o1", now), fetchVersions(c, "o1", now + 10)]);
    expect(c.rpc).toHaveBeenCalledTimes(1);
    await fetchVersions(c, "o1", now + VERSION_SHARE_MS + 1);
    expect(c.rpc).toHaveBeenCalledTimes(2);
  });
});

describe("storage", () => {
  it("keeps at most VC_MAX_ENTRIES copies per library + list, oldest dropped", () => {
    const kv = new MemKV();
    for (let i = 0; i < VC_MAX_ENTRIES + 3; i++)
      writeCopy(cacheKey("u1", "o1", "students", `b1:active:${i}`), 1, page(0), i, kv);
    expect(kv.length).toBe(VC_MAX_ENTRIES);
    expect(kv.getItem(cacheKey("u1", "o1", "students", "b1:active:0"))).toBeNull();
    expect(
      kv.getItem(cacheKey("u1", "o1", "students", `b1:active:${VC_MAX_ENTRIES + 2}`)),
    ).not.toBeNull();
  });

  it("logout clears every phone copy but keeps other app data (offline fee outbox)", () => {
    const kv = new MemKV();
    writeCopy(cacheKey("u1", "o1", "students", "x"), 1, page(1), 1, kv);
    kv.setItem("lp.offlineFees", "[1]");
    clearVersionCache(kv);
    expect([...kv.m.keys()].some((k) => k.startsWith(VC_PREFIX))).toBe(false);
    expect(kv.getItem("lp.offlineFees")).toBe("[1]");
  });

  it("another login on the same phone has its own keys", () => {
    expect(cacheKey("u1", "o1", "students", "x")).not.toBe(cacheKey("u2", "o1", "students", "x"));
  });
});
