import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { makeBackupFile, type BackupFile } from "@/lib/backup";
import {
  availableGroups,
  classifyError,
  fileProblem,
  groupTotals,
  missingColumnName,
  neededBy,
  prepareRow,
  runRestore,
  sortOrgs,
  tablesToRestore,
  withNeeds,
} from "@/lib/restore";

type Row = Record<string, unknown>;
type Err = { code?: string; message?: string } | null;

/** Tiny in-memory stand-in for the Supabase client (select/in, insert, update/eq). */
function fakeDb(
  initial: Record<string, Row[]>,
  rules: { insert?: (table: string, row: Row) => Err; unknownCols?: Record<string, string[]> } = {},
) {
  const db: Record<string, Row[]> = JSON.parse(JSON.stringify(initial));
  const calls: { table: string; op: string; n: number }[] = [];
  const client = {
    from(table: string) {
      return {
        select(col: string) {
          return {
            in: async (c: string, vals: unknown[]) => {
              if (!(table in db)) return { data: null, error: { code: "PGRST205" } };
              return {
                data: db[table]!.filter((r) => vals.includes(r[c])).map((r) => ({ [col]: r[col] })),
                error: null,
              };
            },
          };
        },
        insert: async (rows: Row | Row[]) => {
          const list = Array.isArray(rows) ? rows : [rows];
          calls.push({ table, op: "insert", n: list.length });
          for (const r of list) {
            const bad = (rules.unknownCols?.[table] ?? []).find((k) => k in r);
            if (bad)
              return {
                error: {
                  code: "PGRST204",
                  message: `Could not find the '${bad}' column of '${table}' in the schema cache`,
                },
              };
            const e = rules.insert?.(table, r);
            if (e) return { error: e };
          }
          (db[table] ??= []).push(...list);
          return { error: null };
        },
        update(patch: Row) {
          return {
            eq: async (c: string, v: unknown) => {
              calls.push({ table, op: "update", n: 1 });
              for (const r of db[table] ?? []) if (r[c] === v) Object.assign(r, patch);
              return { error: null };
            },
          };
        },
      };
    },
  };
  return { client: client as unknown as Pick<SupabaseClient, "from">, db, calls };
}

const orgFile = (tables: Record<string, Row[]>, orgId = "o1"): BackupFile =>
  makeBackupFile(
    { kind: "org", orgId, orgName: "Shiv" },
    tables,
    [],
    new Date("2026-12-20T10:00:00Z"),
    "t",
  );

describe("restore: choosing items", () => {
  it("owner sees only library items that have rows", () => {
    const f = orgFile({
      organizations: [{ id: "o1" }],
      branches: [{ id: "b1" }],
      students: [{ id: "s1" }],
      expenses: [],
    });
    expect(availableGroups(f, false).map((g) => g.key)).toEqual(["setup", "students"]);
    expect(availableGroups(f, true).map((g) => g.key)).toEqual(["libraries", "setup", "students"]);
  });

  it("ticking an item adds what it needs", () => {
    const avail = ["setup", "students", "bookings", "payments", "expenses"] as const;
    const s = withNeeds(["payments"], avail);
    expect([...s].sort()).toEqual(["bookings", "payments", "setup", "students"]);
    expect(neededBy("students", s).sort()).toEqual(["bookings", "payments"]);
    expect(neededBy("payments", s)).toEqual([]);
    // needs that aren't in the file are ignored
    expect([...withNeeds(["setup"], ["setup"])]).toEqual(["setup"]);
  });

  it("restores parents before children", () => {
    const t = tablesToRestore(
      new Set(["payments", "bookings", "students", "setup", "libraries", "plans"]),
    );
    expect(t.indexOf("plans")).toBeLessThan(t.indexOf("organizations"));
    expect(t.indexOf("branches")).toBeLessThan(t.indexOf("seats"));
    expect(t.indexOf("bookings")).toBeLessThan(t.indexOf("booking_freezes"));
    expect(t.indexOf("students")).toBeLessThan(t.indexOf("payments"));
    expect(t).not.toContain("invoice_counters");
  });

  it("owner can restore only their own library's file", () => {
    const f = orgFile({ students: [{ id: "s1" }] });
    expect(fileProblem(f, { isAdmin: false, orgId: "o1" })).toBeNull();
    expect(fileProblem(f, { isAdmin: false, orgId: "o2" })).toBe("otherLibrary");
    const all = makeBackupFile(
      { kind: "platform" },
      { students: [{ id: "s" }] },
      [],
      new Date(),
      "t",
    );
    expect(fileProblem(all, { isAdmin: false, orgId: "o1" })).toBe("platformFile");
    expect(fileProblem(all, { isAdmin: true })).toBeNull();
    expect(fileProblem({ format: "x" }, { isAdmin: true })).toBe("invalid");
    expect(fileProblem(orgFile({ students: [] }), { isAdmin: false, orgId: "o1" })).toBe("empty");
  });
});

describe("restore: rows", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  it("prepares rows for the database", () => {
    expect(prepareRow("branches", { id: "b", branch_no: 4 }, { now, keepReferral: false })).toEqual(
      { id: "b" },
    );
    const s = prepareRow(
      "students",
      { id: "s", photo_path: "p", thumb_path: "t", deleted_at: "2026-11-01T00:00:00Z" },
      { now, keepReferral: false },
    );
    expect(s).toMatchObject({ photo_path: "p", thumb_path: "t", deleted_at: now.toISOString() });
    expect(
      prepareRow("students", { id: "s", deleted_at: null }, { now, keepReferral: false })[
        "deleted_at"
      ],
    ).toBeNull();
    expect(
      prepareRow("payments", { id: "p", invoice_no: "LIB1-0001" }, { now, keepReferral: false }),
    ).toEqual({ id: "p", invoice_no: "LIB1-0001" });
    expect(
      prepareRow(
        "organizations",
        { id: "o", referred_by: "x", referred_at: "d" },
        { now, keepReferral: false },
      ),
    ).toEqual({ id: "o", referred_by: null });
    expect(
      prepareRow("organizations", { id: "o", referred_by: "x" }, { now, keepReferral: true })[
        "referred_by"
      ],
    ).toBe("x");
  });

  it("sorts referrers first", () => {
    const out = sortOrgs([
      { id: "c", referred_by: "b" },
      { id: "b", referred_by: "a" },
      { id: "a" },
    ]);
    expect(out.map((r) => r["id"])).toEqual(["a", "b", "c"]);
  });

  it("classifies database errors", () => {
    expect(classifyError({ code: "23505" })).toBe("exists");
    expect(classifyError({ message: "LP_LIMIT_SEATS: plan allows 50 seat(s)" })).toBe("limit");
    expect(classifyError({ message: "LP_SEAT_OVERLAP: seat already booked" })).toBe("clash");
    expect(classifyError({ code: "23503" })).toBe("parent");
    expect(
      classifyError({ code: "42501", message: "new row violates row-level security policy" }),
    ).toBe("locked");
    expect(classifyError({ code: "XX000" })).toBe("other");
    expect(
      missingColumnName({
        code: "PGRST204",
        message: "Could not find the 'upi_qr' column of 'branches' in the schema cache",
      }),
    ).toBe("upi_qr");
    expect(missingColumnName({ code: "23505" })).toBeNull();
  });
});

describe("restore: run", () => {
  it("adds only missing rows and never touches existing ones", async () => {
    const { client, db, calls } = fakeDb({
      branches: [{ id: "b1", name: "Now" }],
      students: [{ id: "s1", name: "Asha (edited)" }],
    });
    const f = orgFile({
      branches: [{ id: "b1", name: "Old", branch_no: 1 }],
      students: [
        { id: "s1", name: "Asha" },
        { id: "s2", name: "Ravi", photo_path: "o1/b1/s2.webp", deleted_at: "2026-11-01T00:00:00Z" },
      ],
    });
    const res = await runRestore(client, f, new Set(["setup", "students"]), {
      now: new Date("2026-12-26T00:00:00Z"),
    });
    expect(db["students"]!.find((s) => s["id"] === "s1")!["name"]).toBe("Asha (edited)");
    expect(db["students"]!.find((s) => s["id"] === "s2")).toMatchObject({
      photo_path: "o1/b1/s2.webp",
      deleted_at: "2026-12-26T00:00:00.000Z",
    });
    expect(db["branches"]!).toHaveLength(1);
    expect(calls.filter((c) => c.table === "branches" && c.op === "insert")).toHaveLength(0);
    expect(groupTotals(res, "students")).toMatchObject({ added: 1, existing: 1, failed: 0 });
    expect(res.studentsToBin).toBe(1);
  });

  it("a bad row doesn't stop the others", async () => {
    const { client, db } = fakeDb(
      { seats: [] },
      {
        insert: (t, r) =>
          t === "seats" && r["id"] === "x3"
            ? { message: "LP_LIMIT_SEATS: plan allows 2 seat(s)" }
            : null,
      },
    );
    const f = orgFile({ seats: [{ id: "x1" }, { id: "x2" }, { id: "x3" }] });
    const res = await runRestore(client, f, new Set(["setup"]));
    expect(db["seats"]!.map((s) => s["id"])).toEqual(["x1", "x2"]);
    expect(groupTotals(res, "setup")).toMatchObject({ added: 2, failed: 1, reasons: { limit: 1 } });
  });

  it("drops a column this database doesn't have yet", async () => {
    const { client, db } = fakeDb({ branches: [] }, { unknownCols: { branches: ["upi_qr"] } });
    const f = orgFile({ branches: [{ id: "b1", name: "A", upi_qr: "upi://pay?pa=x" }] });
    await runRestore(client, f, new Set(["setup"]));
    expect(db["branches"]!).toEqual([{ id: "b1", name: "A" }]);
  });

  it("skips a table the database doesn't have", async () => {
    const { client } = fakeDb({ branches: [] });
    const f = orgFile({ branches: [{ id: "b1" }], fee_plans: [{ id: "f1" }] });
    const res = await runRestore(client, f, new Set(["setup"]));
    expect(res.tables.find((t) => t.table === "fee_plans")?.missingInDb).toBe(true);
    expect(groupTotals(res, "setup").added).toBe(1);
  });

  it("keeps the backup's end date when a booking and its freeze both come back", async () => {
    const { client, db } = fakeDb({ bookings: [], booking_freezes: [], students: [{ id: "s1" }] });
    const f = orgFile({
      students: [{ id: "s1" }],
      bookings: [{ id: "k1", student_id: "s1", end_date: "2027-01-10" }],
      booking_freezes: [{ id: "z1", booking_id: "k1", days: 5 }],
    });
    // the database trigger would push end_date by 5 days; simulate it
    const realFrom = client.from.bind(client);
    (client as { from: unknown }).from = (t: string) => {
      const q = realFrom(t) as unknown as { insert: (r: Row[]) => Promise<{ error: Err }> };
      if (t !== "booking_freezes") return q;
      return {
        ...q,
        insert: async (rows: Row[]) => {
          const r = await q.insert(rows);
          for (const fz of rows) {
            const b = db["bookings"]!.find((x) => x["id"] === fz["booking_id"])!;
            b["end_date"] = "2027-01-15";
          }
          return r;
        },
      };
    };
    await runRestore(client, f, new Set(["bookings"]));
    expect(db["bookings"]![0]!["end_date"]).toBe("2027-01-10");
  });

  it("puts the backup's referral reward in place of the fresh one", async () => {
    const { client, db } = fakeDb(
      { organizations: [{ id: "a" }], referral_rewards: [], payment_requests: [], plans: [] },
      {
        insert: (t, r) =>
          t === "referral_rewards" &&
          db["referral_rewards"]!.some((x) => x["referred_org_id"] === r["referred_org_id"])
            ? { code: "23505", message: "duplicate key" }
            : null,
      },
    );
    // simulate the trigger that creates a pending reward for a referred library
    const realFrom = client.from.bind(client);
    (client as { from: unknown }).from = (t: string) => {
      const q = realFrom(t) as unknown as { insert: (r: Row | Row[]) => Promise<{ error: Err }> };
      if (t !== "organizations") return q;
      return {
        ...q,
        insert: async (rows: Row | Row[]) => {
          const r = await q.insert(rows);
          for (const o of Array.isArray(rows) ? rows : [rows])
            if (o["referred_by"])
              db["referral_rewards"]!.push({
                id: "fresh",
                referred_org_id: o["id"],
                status: "pending",
              });
          return r;
        },
      };
    };
    const f = makeBackupFile(
      { kind: "platform" },
      {
        organizations: [{ id: "a" }, { id: "b", referred_by: "a" }],
        referral_rewards: [
          { id: "r1", referrer_org_id: "a", referred_org_id: "b", status: "used" },
        ],
      },
      [],
      new Date(),
      "t",
    );
    const res = await runRestore(client, f, new Set(["libraries", "referrals"]));
    expect(res.librariesAdded).toBe(1);
    expect(db["referral_rewards"]!).toHaveLength(1);
    expect(db["referral_rewards"]![0]).toMatchObject({
      id: "fresh",
      status: "used",
      referrer_org_id: "a",
    });
  });
});
