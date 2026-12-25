import { describe, expect, it } from "vitest";
import {
  BACKUP_FORMAT,
  BACKUP_TABLES,
  backupFileName,
  collectBackup,
  daysBetweenIST,
  fetchAllPages,
  isBackupFile,
  isMissingTable,
  makeBackupFile,
  slug,
  tablesFor,
  totalRows,
} from "@/lib/backup";
import type { SupabaseClient } from "@supabase/supabase-js";

describe("backup helpers", () => {
  it("names the file with library slug and IST date", () => {
    // 20:00 UTC on 25 Dec = 01:30 IST on 26 Dec
    const at = new Date("2026-12-25T20:00:00Z");
    expect(
      backupFileName({ kind: "org", orgId: "o1", orgName: "Shiv Library, Pritampura" }, at),
    ).toBe("librarypro-backup-shiv-library-pritampura-2026-12-26.json");
    expect(backupFileName({ kind: "platform" }, at)).toBe(
      "librarypro-backup-all-libraries-2026-12-26.json",
    );
    expect(slug("")).toBe("library");
    expect(slug("ज्ञान")).toBe("library");
  });

  it("library backup leaves out platform-only tables", () => {
    const org = tablesFor({ kind: "org", orgId: "o" }).map((t) => t.name);
    expect(org).not.toContain("plans");
    expect(org).not.toContain("platform_settings");
    expect(org).toContain("students");
    expect(tablesFor({ kind: "platform" })).toHaveLength(BACKUP_TABLES.length);
    expect(org.indexOf("branches")).toBeLessThan(org.indexOf("students"));
    expect(org.indexOf("bookings")).toBeLessThan(org.indexOf("booking_freezes"));
  });

  it("reads every page", async () => {
    const all = Array.from({ length: 2500 }, (_, i) => i);
    const { rows, error } = await fetchAllPages(async (from, to) => ({
      data: all.slice(from, to + 1),
      error: null,
    }));
    expect(error).toBeNull();
    expect(rows).toHaveLength(2500);
  });

  it("recognises missing tables", () => {
    expect(isMissingTable({ code: "PGRST205" })).toBe(true);
    expect(isMissingTable({ code: "42P01" })).toBe(true);
    expect(isMissingTable({ message: 'relation "public.offers" does not exist' })).toBe(true);
    expect(isMissingTable({ code: "08006", message: "connection failure" })).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });

  it("builds and validates a file", () => {
    const f = makeBackupFile(
      { kind: "org", orgId: "o1", orgName: "A" },
      { students: [{}, {}], payments: [{}] },
      ["offers"],
      new Date("2026-12-25T10:00:00Z"),
      "test",
    );
    expect(f.format).toBe(BACKUP_FORMAT);
    expect(f.counts).toEqual({ students: 2, payments: 1 });
    expect(totalRows(f)).toBe(3);
    expect(isBackupFile(JSON.parse(JSON.stringify(f)))).toBe(true);
    expect(isBackupFile({ format: "x", version: 1, tables: {} })).toBe(false);
    expect(isBackupFile({ ...f, version: 99 })).toBe(false);
  });

  it("counts whole IST days", () => {
    expect(daysBetweenIST(new Date("2026-12-25T10:00:00Z"), new Date("2026-12-25T17:00:00Z"))).toBe(
      0,
    );
    // 19:00 UTC = 00:30 IST next day
    expect(daysBetweenIST(new Date("2026-12-25T10:00:00Z"), new Date("2026-12-25T19:00:00Z"))).toBe(
      1,
    );
    expect(daysBetweenIST(new Date("2026-12-01T10:00:00Z"), new Date("2026-12-11T10:00:00Z"))).toBe(
      10,
    );
  });
});

/** Tiny fake of the supabase query builder for collectBackup. */
function fakeSupabase(db: Record<string, Record<string, unknown>[] | "missing">) {
  const calls: string[] = [];
  const from = (table: string) => {
    const filters: ((r: Record<string, unknown>) => boolean)[] = [];
    const b = {
      select: () => b,
      eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), b),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), b),
      order: () => b,
      range: async (f: number, to: number) => {
        calls.push(table);
        const rows = db[table];
        if (rows === undefined || rows === "missing")
          return { data: null, error: { code: "PGRST205", message: "not found" } };
        return {
          data: rows.filter((r) => filters.every((fn) => fn(r))).slice(f, to + 1),
          error: null,
        };
      },
    };
    return b;
  };
  return { client: { from } as unknown as SupabaseClient, calls };
}

describe("collectBackup", () => {
  it("only takes this library's rows and skips missing tables", async () => {
    const { client } = fakeSupabase({
      organizations: [{ id: "o1" }, { id: "o2" }],
      branches: [
        { id: "b1", org_id: "o1" },
        { id: "b2", org_id: "o2" },
      ],
      students: [
        { id: "s1", branch_id: "b1", deleted_at: "2026-12-01" },
        { id: "s2", branch_id: "b2" },
      ],
      bookings: [
        { id: "k1", branch_id: "b1" },
        { id: "k2", branch_id: "b2" },
      ],
      booking_freezes: [
        { id: "f1", booking_id: "k1" },
        { id: "f2", booking_id: "k2" },
      ],
      payment_requests: "missing",
    });
    const { tables, skipped } = await collectBackup(client, { kind: "org", orgId: "o1" });
    expect(tables["organizations"]).toEqual([{ id: "o1" }]);
    expect(tables["branches"]).toEqual([{ id: "b1", org_id: "o1" }]);
    expect(tables["students"]).toEqual([{ id: "s1", branch_id: "b1", deleted_at: "2026-12-01" }]);
    expect(tables["booking_freezes"]).toEqual([{ id: "f1", booking_id: "k1" }]);
    expect(skipped).toContain("payment_requests");
    expect(tables["plans"]).toBeUndefined();
  });
});
