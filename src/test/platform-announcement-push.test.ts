import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isPlatformAnnLive,
  nextPhones,
  orgsForAnnouncement,
  platformPushMessage,
  pushToOwnersFor,
  SA_PUSH_PHONES_PER_PART,
  type OrgRow,
} from "@/lib/platform-announcement-push";
import { ownerPushErrorKey } from "@/lib/use-push-to-owners";
import type { ChunkTarget, PushBatch } from "@/lib/cron";

const NOW = Date.parse("2026-12-31T08:00:00Z"); // 13:30 IST
const orgs: OrgRow[] = [
  { id: "o1", plan_id: "p1", plan_expiry: "2027-01-30" },
  { id: "o2", plan_id: "p2", plan_expiry: "2026-12-30" },
  { id: "o3", plan_id: null, plan_expiry: null },
];
const phone = (id: string): ChunkTarget => ({
  id,
  endpoint: `https://p/${id}`,
  p256dh: "k",
  auth: "a",
});

describe("orgsForAnnouncement (same rule as announcement_read RLS)", () => {
  const none = new Map<string, string>();
  it("all / selected / expired", () => {
    expect(
      orgsForAnnouncement({ target: "all", org_ids: [], plan_ids: [] }, orgs, none, NOW),
    ).toEqual(["o1", "o2", "o3"]);
    expect(
      orgsForAnnouncement({ target: "selected", org_ids: ["o2"], plan_ids: [] }, orgs, none, NOW),
    ).toEqual(["o2"]);
    expect(
      orgsForAnnouncement({ target: "expired", org_ids: [], plan_ids: [] }, orgs, none, NOW),
    ).toEqual(["o2", "o3"]);
  });
  it("plan filter + trial (latest plan_history)", () => {
    expect(
      orgsForAnnouncement({ target: "all", org_ids: [], plan_ids: ["p1"] }, orgs, none, NOW),
    ).toEqual(["o1"]);
    const types = new Map([
      ["o1", "paid"],
      ["o2", "free_trial"],
      ["o3", "paid_trial"],
    ]);
    expect(
      orgsForAnnouncement({ target: "trial", org_ids: null, plan_ids: null }, orgs, types, NOW),
    ).toEqual(["o2", "o3"]);
    expect(
      orgsForAnnouncement({ target: "weird", org_ids: [], plan_ids: [] }, orgs, none, NOW),
    ).toEqual([]);
  });
});

describe("helpers", () => {
  it("nextPhones: sorted, cursor, more", () => {
    const list = Array.from({ length: SA_PUSH_PHONES_PER_PART + 5 }, (_, i) =>
      phone(`id-${String(i).padStart(4, "0")}`),
    ).reverse();
    const a = nextPhones(list, null);
    expect(a.part).toHaveLength(SA_PUSH_PHONES_PER_PART);
    expect(a.more).toBe(true);
    expect(a.total).toBe(SA_PUSH_PHONES_PER_PART + 5);
    const b = nextPhones(list, a.part.at(-1)!.id);
    expect(b.part).toHaveLength(5);
    expect(b.more).toBe(false);
    expect(new Set([...a.part, ...b.part].map((p) => p.id)).size).toBe(list.length);
  });
  it("live check, message, error keys", () => {
    expect(isPlatformAnnLive({ status: "published", expires_at: null }, NOW)).toBe(true);
    expect(isPlatformAnnLive({ status: null, expires_at: "2027-01-01T00:00:00Z" }, NOW)).toBe(true);
    expect(isPlatformAnnLive({ status: "draft", expires_at: null }, NOW)).toBe(false);
    expect(
      isPlatformAnnLive({ status: "published", expires_at: "2026-12-30T00:00:00Z" }, NOW),
    ).toBe(false);
    const m = platformPushMessage({ id: "12345678-aaaa", title: "Hi", message: "x ".repeat(300) });
    expect(m.body.length).toBe(200);
    expect(m.url).toBe("/app");
    expect(m.tag).toBe("lp-sa-12345678");
    expect(ownerPushErrorKey("LP_PUSH_NOT_SET_UP")).toBe("notSetUp");
    expect(ownerPushErrorKey("LP_RATE_LIMITED")).toBe("tooMany");
    expect(ownerPushErrorKey("boom")).toBe("failed");
  });
});

/** Tiny fake of the supabase query builder: every call chains, await → table rows. */
function fakeAdmin(tables: Record<string, unknown[]>, deleted: string[]) {
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])] as Record<string, unknown>[];
      let single = false;
      let del = false;
      const q: Record<string, unknown> = {
        select: () => q,
        limit: () => q,
        order: () => q,
        is: () => q,
        delete: () => ((del = true), q),
        eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
        in: (k: string, v: unknown[]) => {
          if (del) deleted.push(...(v as string[]));
          rows = rows.filter((r) => v.includes(r[k]));
          return q;
        },
        maybeSingle: () => ((single = true), q),
        then: (res: (v: unknown) => void) =>
          res({ data: single ? (rows[0] ?? null) : rows, error: null }),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

describe("pushToOwnersFor", () => {
  const base = {
    profiles: [
      { user_id: "sa", role: "super_admin", org_id: null },
      { user_id: "ow1", role: "owner", org_id: "o1" },
      { user_id: "st1", role: "staff", org_id: "o1" },
      { user_id: "ow2", role: "owner", org_id: "o2" },
    ],
    announcements: [
      {
        id: "a1",
        title: "T",
        message: "M",
        target: "selected",
        org_ids: ["o1"],
        plan_ids: [],
        status: "published",
        expires_at: null,
      },
    ],
    organizations: orgs,
    push_subscriptions: [
      { ...phone("s1"), user_id: "ow1" },
      { ...phone("s2"), user_id: "st1" },
      { ...phone("s3"), user_id: "ow2" },
      { ...phone("s4"), user_id: "ow1" },
    ],
  };

  it("only owners of matching libraries; dead phones removed", async () => {
    const deleted: string[] = [];
    const batches: PushBatch[] = [];
    const r = await pushToOwnersFor({
      admin: fakeAdmin(base, deleted),
      uid: "sa",
      id: "a1",
      after: null,
      now: NOW,
      send: async (b) => (batches.push(b), { sent: b.targets.length - 1, failed: 0, gone: ["s4"] }),
    });
    expect(batches.flatMap((b) => b.targets.map((t) => t.id))).toEqual(["s1", "s4"]);
    expect(r).toMatchObject({ phones: 2, sent: 1, total: 2, more: false, after: "s4" });
    expect(deleted).toEqual(["s4"]);
  });

  it("not Super Admin → LP_FORBIDDEN; expired → LP_ANN_EXPIRED", async () => {
    const send = async () => ({ sent: 0, failed: 0, gone: [] });
    await expect(
      pushToOwnersFor({
        admin: fakeAdmin(base, []),
        uid: "ow1",
        id: "a1",
        after: null,
        now: NOW,
        send,
      }),
    ).rejects.toThrow("LP_FORBIDDEN");
    const old = {
      ...base,
      announcements: [{ ...base.announcements[0]!, expires_at: "2026-12-01T00:00:00Z" }],
    };
    await expect(
      pushToOwnersFor({
        admin: fakeAdmin(old, []),
        uid: "sa",
        id: "a1",
        after: null,
        now: NOW,
        send,
      }),
    ).rejects.toThrow("LP_ANN_EXPIRED");
  });
});
