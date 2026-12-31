import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  LIB_ANN_MESSAGE_MAX,
  LIB_ANN_TITLE_MAX,
  expiryFor,
  isLibAnnExpired,
  isLibAnnList,
  isLibAnnMissing,
  validateLibAnn,
} from "@/lib/library-announcement-helpers";
import { ROOTS_FOR_LIST } from "@/lib/live-sync-helpers";
import {
  UNKNOWN_VERSION,
  cacheKey,
  loadWithVersionCheck,
  parseVersions,
  resetSharedVersions,
} from "@/lib/version-cache";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const OLD8 = {
  students: 1,
  bookings: 2,
  payments: 3,
  seats: 4,
  shifts: 5,
  fee_plans: 6,
  expenses: 7,
  waitlist: 8,
};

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

let now = 9_000_000;
beforeEach(() => {
  resetSharedVersions();
  now += 60_000;
});

describe("validateLibAnn (7.4b)", () => {
  it("needs a title and a message within the table limits", () => {
    expect(validateLibAnn("  ", "hi")).toBe("titleEmpty");
    expect(validateLibAnn("x".repeat(LIB_ANN_TITLE_MAX + 1), "hi")).toBe("titleLong");
    expect(validateLibAnn("Holiday", "   ")).toBe("messageEmpty");
    expect(validateLibAnn("Holiday", "m".repeat(LIB_ANN_MESSAGE_MAX + 1))).toBe("messageLong");
    expect(validateLibAnn(" Holiday ", " Closed Sunday ")).toBeNull();
  });
});

describe("expiryFor / isLibAnnExpired", () => {
  // 31 Dec 2026, 00:30 IST = 30 Dec 2026, 19:00 UTC
  const t = Date.parse("2026-12-30T19:00:00Z");
  it("0 = no end date; N days = end of the Nth IST day", () => {
    expect(expiryFor(0, t)).toBeNull();
    // end of 31 Dec IST = 1 Jan 00:00 IST = 31 Dec 18:30 UTC
    expect(expiryFor(1, t)).toBe("2026-12-31T18:30:00.000Z");
    expect(expiryFor(7, t)).toBe("2027-01-06T18:30:00.000Z");
  });
  it("expired only after the end time", () => {
    expect(isLibAnnExpired({ expires_at: null }, t)).toBe(false);
    expect(isLibAnnExpired({ expires_at: "2026-12-31T18:30:00Z" }, t)).toBe(false);
    expect(isLibAnnExpired({ expires_at: "2026-12-30T18:00:00Z" }, t)).toBe(true);
  });
});

describe("table missing / phone copy shape", () => {
  it("knows the 'run the SQL first' answers", () => {
    expect(isLibAnnMissing({ code: "42P01" })).toBe(true);
    expect(isLibAnnMissing({ code: "PGRST205" })).toBe(true);
    expect(isLibAnnMissing({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isLibAnnMissing(null)).toBe(false);
  });
  it("accepts only a ready + rows list", () => {
    expect(isLibAnnList({ ready: true, rows: [{ id: "a", title: "T", message: "M" }] })).toBe(true);
    expect(isLibAnnList({ ready: true, rows: [{ id: "a" }] })).toBe(false);
    expect(isLibAnnList([])).toBe(false);
  });
});

describe("version list 'announcements'", () => {
  it("old server (7.4a SQL not run): other lists keep working, announcements = unknown", () => {
    const v = parseVersions(OLD8);
    expect(v).not.toBeNull();
    expect(v!.students).toBe(1);
    expect(v!.announcements).toBe(UNKNOWN_VERSION);
  });
  it("new server: reads the announcements version; a bad value = full reload", () => {
    expect(parseVersions({ ...OLD8, announcements: 4 })!.announcements).toBe(4);
    expect(parseVersions({ ...OLD8, announcements: -2 })).toBeNull();
    expect(parseVersions({ ...OLD8, announcements: "4" })).toBeNull();
  });
  it("unknown version never saves or uses a phone copy", async () => {
    const kv = new MemKV();
    const c = { rpc: vi.fn(async () => ({ data: OLD8, error: null })) };
    const fetcher = vi.fn(async () => ({ ready: false, rows: [] }));
    const opts = {
      client: c,
      userId: "u1",
      orgId: "o1",
      list: "announcements" as const,
      sub: "library-announcements:o1",
      isData: isLibAnnList,
      fetcher,
      kv,
    };
    await loadWithVersionCheck({ ...opts, now });
    await loadWithVersionCheck({ ...opts, now: now + 10_000 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      kv.getItem(cacheKey("u1", "o1", "announcements", "library-announcements:o1")),
    ).toBeNull();
  });
  it("same version = phone copy, no second download", async () => {
    const kv = new MemKV();
    const c = { rpc: vi.fn(async () => ({ data: { ...OLD8, announcements: 3 }, error: null })) };
    const rows = [{ id: "a", title: "T", message: "M" }];
    const fetcher = vi.fn(async () => ({ ready: true, rows }));
    const opts = {
      client: c,
      userId: "u1",
      orgId: "o1",
      list: "announcements" as const,
      sub: "library-announcements:o1",
      isData: isLibAnnList,
      fetcher,
      kv,
    };
    await loadWithVersionCheck({ ...opts, now });
    resetSharedVersions();
    const r = await loadWithVersionCheck({ ...opts, now: now + 10_000 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(r.source).toBe("phone");
  });
  it("a change refreshes the announcements screen", () => {
    expect(ROOTS_FOR_LIST.announcements).toEqual(["library-announcements"]);
  });
});

describe("text in 3 languages", () => {
  it("same keys in en / hi / hinglish", () => {
    const keys = (o: object): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        v && typeof v === "object" ? keys(v).map((x) => `${k}.${x}`) : [k],
      );
    expect(keys(hi.libAnn)).toEqual(keys(en.libAnn));
    expect(keys(hinglish.libAnn)).toEqual(keys(en.libAnn));
  });
});

describe("7.4d3 progress helpers", () => {
  it("pending = sent but cursor still set", async () => {
    const { isLibAnnPushPending } = await import("@/lib/library-announcement-helpers");
    expect(isLibAnnPushPending({ pushed_at: null, push_cursor: null })).toBe(false);
    expect(isLibAnnPushPending({ pushed_at: "2027-01-01T00:00:00Z", push_cursor: null })).toBe(
      false,
    );
    expect(isLibAnnPushPending({ pushed_at: "2027-01-01T00:00:00Z" })).toBe(false);
    expect(isLibAnnPushPending({ pushed_at: "2027-01-01T00:00:00Z", push_cursor: "abc" })).toBe(
      true,
    );
  });

  it("missing 7.4d2 columns are spotted (old columns read instead)", async () => {
    const { isColumnMissing, LIB_ANN_FIELDS, LIB_ANN_FIELDS_PROGRESS } =
      await import("@/lib/library-announcement-helpers");
    expect(isColumnMissing({ code: "42703", message: "column push_total does not exist" })).toBe(
      true,
    );
    expect(isColumnMissing({ code: "PGRST204" })).toBe(true);
    expect(isColumnMissing({ code: "42501" })).toBe(false);
    expect(isColumnMissing(null)).toBe(false);
    expect(LIB_ANN_FIELDS_PROGRESS.startsWith(LIB_ANN_FIELDS)).toBe(true);
    expect(LIB_ANN_FIELDS_PROGRESS).toContain("push_total");
  });
});
