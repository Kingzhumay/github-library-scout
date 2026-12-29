import { describe, expect, it } from "vitest";
import {
  GROWTH_SUMMARY_KEY,
  buildGrowthMonths,
  firstDataMonth,
  growthRebuildPlan,
  leftMonth,
  mergeGrowthSummary,
  monthStartIso,
  monthsBetween,
  parseGrowthSummary,
  serializeGrowthSummary,
  type GrowthSummary,
} from "@/lib/growth-summary";
import { loadGrowthSummary } from "@/lib/growth-summary-queries";

const today = "2026-12-29";
const now = new Date("2026-12-29T10:00:00Z"); // 29 Dec IST

const saved: GrowthSummary = {
  v: 1,
  builtOn: "2026-11-20",
  builtAt: "2026-11-20T05:00:00.000Z",
  months: [
    { month: "2026-10", newLibraries: 3, left: 0, earnings: 900 },
    { month: "2026-11", newLibraries: 1, left: 0, earnings: 300 },
  ],
};

describe("parseGrowthSummary", () => {
  it("reads a good summary back", () => {
    expect(parseGrowthSummary(serializeGrowthSummary(saved))).toEqual(saved);
  });
  it("odd or old values mean build everything again", () => {
    expect(parseGrowthSummary(null)).toBeNull();
    expect(parseGrowthSummary("not json")).toBeNull();
    expect(parseGrowthSummary(JSON.stringify({ ...saved, v: 2 }))).toBeNull();
    expect(parseGrowthSummary(JSON.stringify({ ...saved, builtOn: "29-12-2026" }))).toBeNull();
    const gap = { ...saved, months: [saved.months[0], { ...saved.months[1], month: "2026-12" }] };
    expect(parseGrowthSummary(JSON.stringify({ ...gap, builtOn: "2026-12-01" }))).toBeNull();
    const neg = { ...saved, months: [{ ...saved.months[0], earnings: -1 }] };
    expect(parseGrowthSummary(JSON.stringify(neg))).toBeNull();
    const future = { ...saved, builtOn: "2026-10-05" }; // has a November month
    expect(parseGrowthSummary(JSON.stringify(future))).toBeNull();
  });
});

describe("months", () => {
  it("lists months across a year end and caps bad ranges", () => {
    expect(monthsBetween("2026-11", "2027-02")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
    expect(monthsBetween("2027-01", "2026-12")).toEqual([]);
    expect(monthsBetween("1990-01", "2026-12")).toHaveLength(120);
  });
  it("month start is midnight India time", () => {
    expect(monthStartIso("2026-12")).toBe("2026-11-30T18:30:00.000Z");
  });
});

describe("growthRebuildPlan", () => {
  it("built today → nothing to do, unless Refresh", () => {
    const s = { ...saved, builtOn: today };
    expect(growthRebuildPlan(s, today)).toBeNull();
    expect(growthRebuildPlan(s, today, true)).toEqual({ from: "2026-12" });
  });
  it("rebuilds from the month of the last build; nothing saved → everything", () => {
    expect(growthRebuildPlan(saved, today)).toEqual({ from: "2026-11" });
    expect(growthRebuildPlan(null, today)).toEqual({ from: null });
    expect(growthRebuildPlan({ ...saved, builtOn: "2027-01-02" }, today)).toEqual({ from: null });
  });
});

describe("buildGrowthMonths", () => {
  const orgs = [
    { id: "a", created_at: "2026-11-30T19:00:00Z", plan_expiry: "2027-01-10" }, // 1 Dec IST
    { id: "b", created_at: "2026-11-05T05:00:00Z", plan_expiry: "2026-12-10" }, // ended, not renewed
    {
      id: "c",
      created_at: "2026-11-06T05:00:00Z",
      plan_expiry: "2027-02-01",
      deleted_at: "2026-12-15T05:00:00Z",
    },
    {
      id: "d",
      created_at: "2026-11-07T05:00:00Z",
      plan_expiry: "2026-11-20",
      deleted_at: "2026-12-20T05:00:00Z",
    },
    { id: "e", created_at: "2026-12-02T05:00:00Z", plan_expiry: "2026-12-29" }, // ends today: not left
  ];
  const history = [
    { mode: "upi" as const, amount: 500, created_at: "2026-11-30T19:00:00Z" }, // Dec IST
    { mode: "cash" as const, amount: "250", created_at: "2026-12-10T05:00:00Z" },
    { mode: "free" as const, amount: 999, created_at: "2026-12-11T05:00:00Z" }, // not money
    { mode: "upi" as const, amount: 100, created_at: "2026-11-10T05:00:00Z" },
  ];

  it("counts new, left and earnings per IST month", () => {
    expect(buildGrowthMonths(orgs, history, "2026-11", today)).toEqual([
      { month: "2026-11", newLibraries: 3, left: 1, earnings: 100 },
      { month: "2026-12", newLibraries: 2, left: 2, earnings: 750 },
    ]);
  });
  it("one library leaves once: the earlier of plan end and recycle bin", () => {
    expect(leftMonth(orgs[3]!, today)).toBe("2026-11");
    expect(leftMonth(orgs[2]!, today)).toBe("2026-12");
    expect(leftMonth(orgs[4]!, today)).toBeNull();
  });
  it("first month with data, else this month", () => {
    expect(firstDataMonth(orgs, history, today)).toBe("2026-11");
    expect(firstDataMonth([], [], today)).toBe("2026-12");
  });
});

describe("mergeGrowthSummary", () => {
  it("keeps frozen past months, replaces from the rebuilt month on", () => {
    const rebuilt = [
      { month: "2026-11", newLibraries: 2, left: 1, earnings: 400 },
      { month: "2026-12", newLibraries: 5, left: 0, earnings: 50 },
    ];
    const s = mergeGrowthSummary(saved, rebuilt, "2026-11", now);
    expect(s.months.map((m) => m.month)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(s.months[0]).toEqual(saved.months[0]); // October never changes
    expect(s.months[1]!.earnings).toBe(400);
    expect(s.builtOn).toBe(today);
    expect(parseGrowthSummary(serializeGrowthSummary(s))).toEqual(s);
  });
});

/** Tiny fake of the supabase-js builder: records each call, answers by table. */
function fakeClient(tables: { setting: string | null; orgs: unknown[]; history: unknown[] }) {
  const calls: { table: string; ops: [string, unknown[]][] }[] = [];
  const upserts: unknown[] = [];
  const from = (table: string) => {
    const entry = { table, ops: [] as [string, unknown[]][] };
    calls.push(entry);
    const result = () => {
      if (table === "platform_settings")
        return { data: tables.setting === null ? null : { value: tables.setting }, error: null };
      if (table === "organizations") return { data: tables.orgs, error: null };
      return { data: tables.history, error: null };
    };
    const builder: Record<string, unknown> = {};
    for (const op of ["select", "eq", "in", "gte", "order", "range", "maybeSingle"])
      builder[op] = (...args: unknown[]) => {
        entry.ops.push([op, args]);
        return builder;
      };
    builder["upsert"] = (row: unknown) => {
      upserts.push(row);
      return Promise.resolve({ data: null, error: null });
    };
    builder["then"] = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok);
    return builder;
  };
  return { client: { from }, calls, upserts };
}

describe("loadGrowthSummary", () => {
  it("built today: one small read, no rebuild, no save", async () => {
    const f = fakeClient({
      setting: serializeGrowthSummary({ ...saved, builtOn: today }),
      orgs: [],
      history: [],
    });
    const res = await loadGrowthSummary(f.client, { now });
    expect(res.rebuilt).toBe(false);
    expect(f.calls.map((c) => c.table)).toEqual(["platform_settings"]);
    expect(f.upserts).toHaveLength(0);
  });

  it("older build: reads money only from the unfinished month on and saves it back", async () => {
    const f = fakeClient({
      setting: serializeGrowthSummary(saved),
      orgs: [{ id: "a", created_at: "2026-12-02T05:00:00Z", plan_expiry: "2027-01-01" }],
      history: [{ mode: "upi", amount: 700, created_at: "2026-12-03T05:00:00Z" }],
    });
    const res = await loadGrowthSummary(f.client, { now });
    const hist = f.calls.find((c) => c.table === "plan_history")!;
    expect(hist.ops).toContainEqual(["in", ["mode", ["upi", "cash"]]]);
    expect(hist.ops).toContainEqual(["gte", ["created_at", monthStartIso("2026-11")]]);
    expect(res.summary.months).toEqual([
      saved.months[0],
      { month: "2026-11", newLibraries: 0, left: 0, earnings: 0 },
      { month: "2026-12", newLibraries: 1, left: 0, earnings: 700 },
    ]);
    expect(f.upserts).toEqual([
      { key: GROWTH_SUMMARY_KEY, value: serializeGrowthSummary(res.summary), is_public: false },
    ]);
    expect(res.saved).toBe(true);
  });

  it("nothing saved: builds every month from the first library", async () => {
    const f = fakeClient({
      setting: null,
      orgs: [{ id: "a", created_at: "2026-10-02T05:00:00Z", plan_expiry: "2027-01-01" }],
      history: [],
    });
    const res = await loadGrowthSummary(f.client, { now });
    const hist = f.calls.find((c) => c.table === "plan_history")!;
    expect(hist.ops.some(([op]) => op === "gte")).toBe(false);
    expect(res.summary.months.map((m) => m.month)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(res.summary.months[0]!.newLibraries).toBe(1);
  });
});
