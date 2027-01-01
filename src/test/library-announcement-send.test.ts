import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ANN_CALL_BUDGET,
  ANN_FIXED_CALLS,
  ANN_PHONES_PER_PART,
  annPushMessage,
  continueAnnouncementFor,
  rpcMissing,
  sendAnnouncementFor,
} from "@/lib/library-announcement-send";
import { annSendErrorKey } from "@/lib/library-announcement-helpers";
import {
  MAX_SELF_CALLS_PER_REQUEST,
  PARALLEL_CHUNKS,
  sendInGroups,
  type PushBatch,
} from "@/lib/cron";

type Res = { data: unknown; error: { code?: string } | null };
type Call = { table: string; op: string; args: unknown[] };

const ANN = "11111111-1111-4111-8111-111111111111";
const sub = (i: number) => ({
  id: `s${i}`,
  endpoint: `https://push.example/${i}`,
  p256dh: "p".repeat(87),
  auth: "a".repeat(22),
});

/** Tiny fake of the service-key client: answers by table + first verb. */
function fakeAdmin(o: {
  role?: string;
  writable?: boolean;
  /** 8.8a org_service_on() not created yet → falls back to org_writable(). */
  noServiceFn?: boolean;
  ann?: Record<string, unknown> | null;
  annError?: { code?: string } | null;
  claimed?: boolean;
  students?: number;
  subsPerRead?: number;
  /** 7.4d2 RPC answer; undefined = RPC missing (SQL not run → old 7.4c path). */
  next?: (args: Record<string, unknown>) => {
    data?: unknown;
    error?: { code?: string; message?: string };
  };
}) {
  const calls: Call[] = [];
  const answer = (table: string, op: string): Res => {
    if (table === "profiles" && op === "select:role, org_id")
      return { data: { role: o.role ?? "owner", org_id: "org1" }, error: null };
    if (table === "profiles")
      return {
        data: Array.from({ length: o.students ?? 0 }, (_, i) => ({ user_id: `u${i}` })),
        error: null,
      };
    if (table === "library_announcements" && op.startsWith("select"))
      return { data: o.ann === undefined ? null : o.ann, error: o.annError ?? null };
    if (table === "library_announcements" && op === "update:pushed_at")
      return { data: o.claimed === false ? [] : [{ id: ANN }], error: null };
    if (table === "push_subscriptions" && op.startsWith("select"))
      return {
        data: Array.from({ length: o.subsPerRead ?? 0 }, (_, i) => sub(calls.length * 1000 + i)),
        error: null,
      };
    return { data: null, error: null };
  };
  const builder = (table: string, op: string) => {
    const call: Call = { table, op, args: [] };
    calls.push(call);
    const b: Record<string, unknown> = {};
    for (const m of ["eq", "is", "in", "limit", "select", "order"])
      b[m] = (...args: unknown[]) => {
        call.args.push([m, ...args]);
        return b;
      };
    b["maybeSingle"] = () => Promise.resolve(answer(table, op));
    b["then"] = (ok: (r: Res) => unknown, bad: (e: unknown) => unknown) =>
      Promise.resolve(answer(table, op)).then(ok, bad);
    return b;
  };
  const admin = {
    from: (table: string) => ({
      select: (cols: string) => builder(table, `select:${cols}`),
      update: (v: Record<string, unknown>) => builder(table, `update:${Object.keys(v).join(",")}`),
      delete: () => builder(table, "delete"),
    }),
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ table: "rpc", op: name, args: [args] });
      if (name === "org_service_on") {
        if (o.noServiceFn)
          return Promise.resolve({
            data: null,
            error: { code: "PGRST202", message: "Could not find the function org_service_on" },
          });
        return Promise.resolve({ data: o.writable ?? true, error: null });
      }
      if (name === "org_writable")
        return Promise.resolve({ data: o.writable ?? true, error: null });
      if (name === "lp_ann_push_next") {
        if (!o.next)
          return Promise.resolve({
            data: null,
            error: { code: "PGRST202", message: "Could not find the function lp_ann_push_next" },
          });
        const r = o.next(args);
        return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  } as unknown as SupabaseClient;
  return { admin, calls };
}

const open = {
  id: ANN,
  title: "Holiday",
  message: "Closed on Sunday",
  expires_at: null,
  pushed_at: null,
};
const okSend = async (b: PushBatch) => ({ sent: b.targets.length, failed: 0, gone: [] });

describe("7.4c send announcement (old path, 7.4d2 SQL not run)", () => {
  it("today: no students → 0 phones, row still marked sent", async () => {
    const { admin, calls } = fakeAdmin({ ann: open });
    const r = await sendAnnouncementFor({ admin, uid: "o1", id: ANN, send: okSend });
    expect(r).toEqual({
      phones: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      more: false,
      total: 0,
      needsSql: true,
    });
    expect(calls.some((c) => c.op === "update:pushed_at")).toBe(true);
    expect(calls.some((c) => c.op === "update:push_sent")).toBe(true);
    expect(calls.some((c) => c.table === "push_subscriptions")).toBe(false);
  });

  it("sends in chunks of 4 and saves the count", async () => {
    const { admin, calls } = fakeAdmin({ ann: open, students: 3, subsPerRead: 10 });
    const sizes: number[] = [];
    const r = await sendAnnouncementFor({
      admin,
      uid: "o1",
      id: ANN,
      send: async (b) => {
        sizes.push(b.targets.length);
        return { sent: b.targets.length, failed: 0, gone: b.targets[0] ? [b.targets[0].id] : [] };
      },
    });
    expect(sizes).toEqual([4, 4, 2]);
    expect(r).toMatchObject({ phones: 10, sent: 10, failed: 0, skipped: 0 });
    const saved = calls.find((c) => c.op === "update:push_sent");
    expect(saved).toBeTruthy();
    expect(calls.filter((c) => c.table === "push_subscriptions" && c.op === "delete")).toHaveLength(
      1,
    );
  });

  it("stays under the outside-call budget (skips the rest)", async () => {
    const { admin } = fakeAdmin({ ann: open, students: 1, subsPerRead: 400 });
    let chunks = 0;
    const r = await sendAnnouncementFor({
      admin,
      uid: "o1",
      id: ANN,
      send: async (b) => {
        chunks++;
        return { sent: b.targets.length, failed: 0, gone: [] };
      },
    });
    // 7.4d1: Cloudflare allows max 32 Worker invocations per request → max 30 SELF calls.
    expect(chunks).toBe(
      Math.min(MAX_SELF_CALLS_PER_REQUEST, ANN_CALL_BUDGET - ANN_FIXED_CALLS - 1),
    );
    expect(chunks).toBeLessThanOrEqual(30);
    expect(r.sent).toBe(chunks * 4);
    expect(r.sent + r.skipped).toBe(400);
    expect(r.skipped).toBeGreaterThan(0);
  });

  it("7.4d1: chunks go max 6 at a time, never more", async () => {
    const { admin } = fakeAdmin({ ann: open, students: 1, subsPerRead: 100 });
    let open_ = 0;
    let peak = 0;
    const r = await sendAnnouncementFor({
      admin,
      uid: "o1",
      id: ANN,
      send: async (b) => {
        open_++;
        peak = Math.max(peak, open_);
        await new Promise((ok) => setTimeout(ok, 1));
        open_--;
        return { sent: b.targets.length, failed: 0, gone: [] };
      },
    });
    expect(peak).toBe(PARALLEL_CHUNKS);
    expect(r).toMatchObject({ phones: 100, sent: 100, failed: 0, skipped: 0 });
  });

  it("sendInGroups keeps order and turns a throw into null", async () => {
    const res = await sendInGroups(
      [1, 2, 3, 4, 5, 6, 7],
      async (n) => {
        if (n === 3) throw new Error("x");
        return n * 10;
      },
      3,
    );
    expect(res).toEqual([10, 20, null, 40, 50, 60, 70]);
  });

  it("a failing chunk counts as failed, others still go", async () => {
    const { admin } = fakeAdmin({ ann: open, students: 1, subsPerRead: 8 });
    let n = 0;
    const r = await sendAnnouncementFor({
      admin,
      uid: "o1",
      id: ANN,
      send: async (b) => {
        if (n++ === 0) throw new Error("x");
        return { sent: b.targets.length, failed: 0, gone: [] };
      },
    });
    expect(r).toMatchObject({ sent: 4, failed: 4 });
  });

  it("refuses non-owner, locked, missing, sent, expired, double tap", async () => {
    const go = (o: Parameters<typeof fakeAdmin>[0]) =>
      sendAnnouncementFor({
        admin: fakeAdmin(o).admin,
        uid: "x",
        id: ANN,
        send: okSend,
        now: Date.parse("2027-01-05T00:00:00Z"),
      });
    await expect(go({ role: "staff", ann: open })).rejects.toThrow("LP_FORBIDDEN");
    await expect(go({ writable: false, ann: open })).rejects.toThrow("LP_LOCKED");
    await expect(go({ writable: false, noServiceFn: true, ann: open })).rejects.toThrow(
      "LP_LOCKED",
    );
    await expect(go({ ann: null })).rejects.toThrow("LP_NOT_FOUND");
    await expect(go({ annError: { code: "PGRST205" } })).rejects.toThrow("LP_ANN_DB_MISSING");
    await expect(go({ ann: { ...open, pushed_at: "2027-01-01T00:00:00Z" } })).rejects.toThrow(
      "LP_ANN_ALREADY_SENT",
    );
    await expect(go({ ann: { ...open, expires_at: "2027-01-01T00:00:00Z" } })).rejects.toThrow(
      "LP_ANN_EXPIRED",
    );
    await expect(go({ ann: open, claimed: false })).rejects.toThrow("LP_ANN_ALREADY_SENT");
  });

  it("push text is short, opens the announcements screen", () => {
    const m = annPushMessage({ id: ANN, title: "T", message: "a\n\n".repeat(150) });
    expect(m.body.length).toBeLessThanOrEqual(200);
    expect(m.url).toBe("/app/announcements");
    expect(m.tag).toBe("lp-ann-11111111");
    expect(annPushMessage({ id: ANN, title: "T", message: "  " }).body).toBe("T");
  });

  it("error codes map to screen texts", () => {
    expect(annSendErrorKey("LP_ANN_ALREADY_SENT")).toBe("alreadySent");
    expect(annSendErrorKey("LP_ANN_EXPIRED")).toBe("expired");
    expect(annSendErrorKey("LP_FORBIDDEN")).toBe("locked");
    expect(annSendErrorKey("LP_PUSH_NOT_SET_UP")).toBe("notSetUp");
    expect(annSendErrorKey("LP_RATE_LIMITED")).toBe("tooMany");
    expect(annSendErrorKey("boom")).toBe("failed");
  });
});

/** Fake 7.4d2 cursor: `phones` student phones, handed out ≤limit at a time, each once. */
function cursorDb(phones: number) {
  let at = 0;
  let started = false;
  const handed: string[] = [];
  const next = (args: Record<string, unknown>) => {
    if (args["p_first"] === true) {
      if (started) return { error: { code: "P0001", message: "LP_ANN_ALREADY_SENT" } };
      started = true;
    } else if (!started) return { error: { code: "P0001", message: "LP_ANN_NOT_STARTED" } };
    const lim = Math.min(Number(args["p_limit"]), 120);
    const targets = Array.from({ length: Math.max(0, Math.min(lim, phones - at)) }, (_, i) =>
      sub(at + i),
    );
    at += targets.length;
    handed.push(...targets.map((x) => x.id));
    const more = at < phones;
    return { data: { targets, more, done: !more, total: phones } };
  };
  return { next, handed, started: () => started };
}

describe("7.4d3 send in parts (7.4d2 cursor)", () => {
  it("part size = 30 chunks × 4 = 120 phones", () => {
    expect(ANN_PHONES_PER_PART).toBe(120);
  });

  it("small library (85 phones): one tap, done, count saved by RPC", async () => {
    const db = cursorDb(85);
    const { admin, calls } = fakeAdmin({ ann: open, next: db.next });
    const r = await sendAnnouncementFor({ admin, uid: "o1", id: ANN, send: okSend });
    expect(r).toEqual({ phones: 85, sent: 85, failed: 0, skipped: 0, more: false, total: 85 });
    const add = calls.find((c) => c.op === "lp_ann_push_add_sent");
    expect(add?.args[0]).toEqual({ p_ann: ANN, p_sent: 85 });
    const first = calls.find((c) => c.op === "lp_ann_push_next");
    expect(first?.args[0]).toMatchObject({ p_first: true, p_limit: 120 });
    expect(calls.some((c) => c.op === "update:pushed_at")).toBe(false);
    expect(calls.some((c) => c.table === "profiles" && c.op === "select:user_id")).toBe(false);
  });

  it("big library (500 phones): tap + next parts, every phone once, ≤30 chunks each", async () => {
    const db = cursorDb(500);
    const seen: string[] = [];
    let chunks = 0;
    const send = async (b: PushBatch) => {
      chunks++;
      seen.push(...b.targets.map((x) => x.id));
      return { sent: b.targets.length, failed: 0, gone: [] };
    };
    const after = { ...open, pushed_at: "2027-01-01T00:00:00Z" };
    const first = await sendAnnouncementFor({
      admin: fakeAdmin({ ann: open, next: db.next }).admin,
      uid: "o1",
      id: ANN,
      send,
    });
    expect(first).toMatchObject({ phones: 120, sent: 120, more: true, total: 500 });
    expect(chunks).toBe(30);
    let parts = 1;
    let r = first;
    while (r.more) {
      chunks = 0;
      r = await continueAnnouncementFor({
        admin: fakeAdmin({ ann: after, next: db.next }).admin,
        uid: "o1",
        id: ANN,
        send,
      });
      expect(chunks).toBeLessThanOrEqual(30);
      parts++;
    }
    expect(parts).toBe(5); // 120 × 4 + 20
    expect(seen).toHaveLength(500);
    expect(new Set(seen).size).toBe(500);
  });

  it("next part after done: 0 phones, more false", async () => {
    const after = { ...open, pushed_at: "2027-01-01T00:00:00Z" };
    const r = await continueAnnouncementFor({
      admin: fakeAdmin({
        ann: after,
        next: () => ({ data: { targets: [], more: false, done: true, total: 7 } }),
      }).admin,
      uid: "o1",
      id: ANN,
      send: okSend,
    });
    expect(r).toEqual({ phones: 0, sent: 0, failed: 0, skipped: 0, more: false, total: 7 });
  });

  it("next part: owner only, own library, plan lock, expiry, started, SQL there", async () => {
    const after = { ...open, pushed_at: "2027-01-01T00:00:00Z" };
    const db = cursorDb(10);
    const go = (o: Parameters<typeof fakeAdmin>[0]) =>
      continueAnnouncementFor({
        admin: fakeAdmin(o).admin,
        uid: "x",
        id: ANN,
        send: okSend,
        now: Date.parse("2027-01-05T00:00:00Z"),
      });
    await expect(go({ role: "staff", ann: after, next: db.next })).rejects.toThrow("LP_FORBIDDEN");
    await expect(go({ writable: false, ann: after, next: db.next })).rejects.toThrow("LP_LOCKED");
    await expect(go({ ann: null, next: db.next })).rejects.toThrow("LP_NOT_FOUND");
    await expect(
      go({ ann: { ...after, expires_at: "2027-01-01T00:00:00Z" }, next: db.next }),
    ).rejects.toThrow("LP_ANN_EXPIRED");
    await expect(go({ ann: open, next: db.next })).rejects.toThrow("LP_ANN_NOT_STARTED");
    await expect(go({ ann: after })).rejects.toThrow("LP_ANN_DB_MISSING");
    expect(db.started()).toBe(false);
  });

  it("double tap with the cursor: second tap is refused", async () => {
    const db = cursorDb(5);
    await sendAnnouncementFor({
      admin: fakeAdmin({ ann: open, next: db.next }).admin,
      uid: "o1",
      id: ANN,
      send: okSend,
    });
    await expect(
      sendAnnouncementFor({
        admin: fakeAdmin({ ann: open, next: db.next }).admin,
        uid: "o1",
        id: ANN,
        send: okSend,
      }),
    ).rejects.toThrow("LP_ANN_ALREADY_SENT");
    expect(db.handed).toHaveLength(5);
  });

  it("a failing chunk counts as failed; only reached phones are added", async () => {
    const db = cursorDb(8);
    let n = 0;
    const { admin, calls } = fakeAdmin({ ann: open, next: db.next });
    const r = await sendAnnouncementFor({
      admin,
      uid: "o1",
      id: ANN,
      send: async (b) => {
        if (n++ === 0) throw new Error("x");
        return { sent: b.targets.length, failed: 0, gone: [b.targets[0]!.id] };
      },
    });
    expect(r).toMatchObject({ sent: 4, failed: 4, more: false });
    expect(calls.find((c) => c.op === "lp_ann_push_add_sent")?.args[0]).toEqual({
      p_ann: ANN,
      p_sent: 4,
    });
    expect(calls.filter((c) => c.table === "push_subscriptions" && c.op === "delete")).toHaveLength(
      1,
    );
  });

  it("RPC errors: missing function is spotted, other errors are not", () => {
    expect(rpcMissing({ code: "PGRST202" })).toBe(true);
    expect(rpcMissing({ code: "42883" })).toBe(true);
    expect(rpcMissing({ code: "P0001", message: "LP_ANN_ALREADY_SENT" })).toBe(false);
    expect(rpcMissing(null)).toBe(false);
  });
});
