import { describe, expect, it, vi } from "vitest";
import { DAILY_CRON, runCron, type ChunkTarget, type PushBatch } from "@/lib/cron";
import { WORKER_JOBS, scheduledHandler } from "@/lib/cron-worker";
import {
  USAGE_ALERT_LANG,
  USAGE_ALERT_URL,
  buildUsageAlertPush,
  createUsageAlertJob,
  type UsageAlertDeps,
} from "@/lib/usage-alert-push";
import { isMissingFunction, parseUsageAlertInput } from "@/lib/usage-alert-job.server";
import { FREE_DB_BYTES, type Meter, type UsageMeters } from "@/lib/usage-meters";

const MB = 1024 * 1024;
const meter = (id: Meter["id"], used: number, limit: number): Meter => ({
  id,
  used,
  limit,
  unit: "count",
  reset: "daily_utc" as Meter["reset"],
  resetAt: null,
});
const meters = (...m: Meter[]): UsageMeters => ({
  supabase: { status: "ok", meters: m.filter((x) => x.id.startsWith("sb_")) },
  cloudflare: { status: "ok", meters: m.filter((x) => x.id.startsWith("cf_")) },
  checkedAt: "2026-12-31T02:30:00.000Z",
});
const phone = (i: number): ChunkTarget => ({
  id: `sub-${i}`,
  endpoint: `https://push.example/${i}`,
  p256dh: "P".repeat(87),
  auth: "a".repeat(22),
});
const run = (job: ReturnType<typeof createUsageAlertJob>) =>
  job.run({ cron: DAILY_CRON, scheduledTime: 0 });

function deps(over: Partial<Omit<UsageAlertDeps, "log">> = {}) {
  const d = {
    loadInput: vi.fn(async () => ({ dbBytes: 100 * MB, targets: [phone(1)] })),
    loadMeters: vi.fn(async () => meters(meter("cf_requests", 10_000, 100_000))),
    deleteGone: vi.fn(async () => {}),
    log: vi.fn(),
    ...over,
  };
  return d;
}

describe("Step 7.5 usage-alert push", () => {
  it("is registered in the Worker cron at 08:00 IST", () => {
    expect(WORKER_JOBS.map((j) => j.name)).toEqual(["usage-alert"]);
    expect(WORKER_JOBS[0]!.crons).toEqual([DAILY_CRON]);
    expect(USAGE_ALERT_LANG).toBe("hinglish");
  });

  it("all meters below 70% → no push", async () => {
    const d = deps();
    expect(await run(createUsageAlertJob(d))).toEqual([]);
    expect(d.log).toHaveBeenCalledWith("all meters below 70%");
  });

  it("no Super Admin phone → stops before the meter API calls", async () => {
    const d = deps({ loadInput: vi.fn(async () => ({ dbBytes: 490 * MB, targets: [] })) });
    expect(await run(createUsageAlertJob(d))).toEqual([]);
    expect(d.loadMeters).not.toHaveBeenCalled();
  });

  it("SQL not run yet → nothing sent, clear log, no meter calls", async () => {
    const d = deps({ loadInput: vi.fn(async () => "missing" as const) });
    expect(await run(createUsageAlertJob(d))).toEqual([]);
    expect(d.loadMeters).not.toHaveBeenCalled();
    expect(String(d.log.mock.calls[0]?.[0])).toContain("database update needed");
  });

  it("amber meter → one push to every Super Admin phone, opens Settings", async () => {
    const d = deps({
      loadInput: vi.fn(async () => ({ dbBytes: 100 * MB, targets: [phone(1), phone(2)] })),
      loadMeters: vi.fn(async () => meters(meter("cf_requests", 75_000, 100_000))),
    });
    const out = await run(createUsageAlertJob(d));
    expect(out).toHaveLength(1);
    expect(out[0]!.targets.map((t) => t.id)).toEqual(["sub-1", "sub-2"]);
    expect(out[0]!.message).toEqual({
      title: "Free plan ka usage 70% paar",
      body: "Aaj ki Worker requests 75%. Full hone se pehle paid plan ki taiyari karo.",
      url: USAGE_ALERT_URL,
      tag: "lp-usage",
    });
  });

  it("database size alone can trigger red, highest meter first", async () => {
    const d = deps({
      loadInput: vi.fn(async () => ({ dbBytes: 0.95 * FREE_DB_BYTES, targets: [phone(1)] })),
      loadMeters: vi.fn(async () => meters(meter("sb_mau", 40_000, 50_000))),
    });
    const [b] = await run(createUsageAlertJob(d));
    expect(b!.message.title).toBe("Free plan lagbhag full: ek meter 90% paar");
    expect(
      b!.message.body.startsWith("Database (Supabase Free 500 MB) 95%, Monthly active users 80%"),
    ).toBe(true);
  });

  it("meter sources that failed / are not set up are ignored", async () => {
    const d = deps({
      loadMeters: vi.fn(
        async () =>
          ({
            supabase: { status: "error", code: "LP_SB_500" },
            cloudflare: { status: "not_configured", missing: ["CLOUDFLARE_API_TOKEN"] },
            checkedAt: "x",
          }) as UsageMeters,
      ),
    });
    expect(await run(createUsageAlertJob(d))).toEqual([]);
  });

  it("text exists in en / hi / hinglish and stays within push limits", () => {
    const alert = {
      level: "red" as const,
      items: (
        [
          "sb_egress_uncached",
          "sb_egress_cached",
          "sb_storage",
          "sb_mau",
          "sb_functions",
          "cf_requests",
          "cf_r2_storage",
          "cf_r2_class_a",
          "cf_r2_class_b",
        ] as const
      ).map((id) => ({ id, pct: 99, level: "red" as const })),
    };
    for (const lang of ["en", "hi", "hinglish"] as const) {
      const m = buildUsageAlertPush(alert, lang);
      expect(m.title.length).toBeGreaterThan(0);
      expect(m.title.length).toBeLessThanOrEqual(80);
      expect(m.body.length).toBeLessThanOrEqual(200);
      expect(m.body).not.toContain("{{");
    }
    expect(buildUsageAlertPush(alert, "hi").title).toContain("फ्री प्लान");
  });

  it("whole cron run: 20 phones → 5 chunks, gone phones cleaned up once", async () => {
    const targets = Array.from({ length: 20 }, (_, i) => phone(i));
    const d = deps({
      loadInput: vi.fn(async () => ({ dbBytes: 480 * MB, targets })),
    });
    const sent: PushBatch[] = [];
    const sum = await runCron({
      cron: DAILY_CRON,
      scheduledTime: 0,
      jobs: [createUsageAlertJob(d)],
      send: async (b) => {
        sent.push(b);
        return {
          sent: b.targets.length,
          failed: 0,
          gone: b.targets[0]!.id === "sub-0" ? ["sub-0"] : [],
        };
      },
    });
    expect(sum).toMatchObject({ jobs: 1, chunks: 5, sent: 20, failed: 0, gone: 1, skipped: 0 });
    expect(new Set(sent.flatMap((b) => b.targets.map((t) => t.id))).size).toBe(20);
    expect(d.deleteGone).toHaveBeenCalledTimes(1);
    expect(d.deleteGone).toHaveBeenCalledWith(["sub-0"]);
  });

  it("a broken read is counted as a job error, the cron keeps going", async () => {
    const d = deps({
      loadInput: vi.fn(async () => Promise.reject(new Error("LP_USAGE_INPUT (500)"))),
    });
    const sum = await runCron({
      cron: DAILY_CRON,
      scheduledTime: 0,
      jobs: [createUsageAlertJob(d)],
      send: vi.fn(),
    });
    expect(sum.errors).toEqual(["usage-alert: LP_USAGE_INPUT (500)"]);
    expect(sum.chunks).toBe(0);
  });

  it("no VAPID keys → cron skips before any job runs", async () => {
    const d = deps();
    expect(
      await scheduledHandler({ cron: DAILY_CRON, scheduledTime: 0 }, {}, [createUsageAlertJob(d)]),
    ).toBeNull();
    expect(d.loadInput).not.toHaveBeenCalled();
  });

  it("parses the RPC result safely", () => {
    expect(parseUsageAlertInput({ db_bytes: 1234, targets: [phone(1), { id: 1 }, null] })).toEqual({
      dbBytes: 1234,
      targets: [phone(1)],
    });
    expect(parseUsageAlertInput(null)).toEqual({ dbBytes: null, targets: [] });
    expect(parseUsageAlertInput({ db_bytes: "x", targets: "no" })).toEqual({
      dbBytes: null,
      targets: [],
    });
  });

  it("knows when the 7.5 SQL is missing", () => {
    expect(isMissingFunction({ code: "PGRST202" })).toBe(true);
    expect(
      isMissingFunction({ message: "Could not find the function public.lp_usage_alert_input" }),
    ).toBe(true);
    expect(isMissingFunction({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingFunction(null)).toBe(false);
  });
});
