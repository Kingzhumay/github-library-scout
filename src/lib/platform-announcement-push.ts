import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHUNK_SIZE,
  MAX_SELF_CALLS_PER_REQUEST,
  sendInGroups,
  splitChunks,
  type ChunkResult,
  type ChunkTarget,
  type PushBatch,
} from "@/lib/cron";

/**
 * 31 Dec 2026 (owner ne "haan" bola) — Super Admin ki suchna / update publish hote hi
 * **library owners** ke phones par push (sound wala notification, phone khud bajata hai).
 *
 * Kaun: wahi libraries jinhe ye suchna ghanti mein dikhti hai (`announcement_read` RLS ka hi
 * rule, yahan JS mein: plan_ids, target all / selected / expired / trial), un libraries ke
 * `profiles.role = 'owner'` logins ke saare phones (`push_subscriptions`). Staff ko nahi.
 *
 * Ek request = max 30 chunks × 4 = 120 phones (Cloudflare 32-invocation limit, 7.4d1).
 * Zyada phones → `more: true` + `after` (aakhri phone id); Super Admin ki screen agla hissa
 * fresh request mein maangti hai. Phones id ke order mein, to koi phone do baar nahi.
 * Koi naya SQL nahi: "ek hi baar" ka claim nahi hai — push sirf publish wale tap ke baad
 * screen se chalta hai (edit / save par nahi). Same `tag` = phone par ek hi notification.
 * Outside calls (75 libraries): login, profile, suchna, libraries, trial history (sirf trial),
 * owners, phones, cleanup ≈ 8–10 + ≤30 chunks < 50.
 */
export const SA_PUSH_PHONES_PER_PART = MAX_SELF_CALLS_PER_REQUEST * CHUNK_SIZE;
export const SA_PUSH_BODY_MAX = 200;
const IDS_PER_READ = 150;

export type PlatformAnn = {
  id: string;
  title: string;
  message: string;
  target: string;
  org_ids: string[] | null;
  plan_ids: string[] | null;
  status: string | null;
  expires_at: string | null;
};

export type OrgRow = {
  id: string;
  plan_id: string | null;
  plan_expiry: string | null;
};

export type OwnerPushResult = {
  phones: number;
  sent: number;
  failed: number;
  /** Is suchna ke saare owner phones (sab hisse mila kar). */
  total: number;
  more: boolean;
  /** Agle hisse ke liye: is hisse ka aakhri phone id. */
  after: string | null;
};

const todayIST = (now: number) => new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);

export function isPlatformAnnLive(a: Pick<PlatformAnn, "status" | "expires_at">, now: number) {
  if (a.status && a.status !== "published") return false;
  return !a.expires_at || Date.parse(a.expires_at) > now;
}

/**
 * Same rule as the `announcement_read` policy (20261227160000): plan filter, then target.
 * `latestType` = har library ki sabse nayi plan_history type (sirf "trial" ke liye chahiye).
 */
export function orgsForAnnouncement(
  ann: Pick<PlatformAnn, "target" | "org_ids" | "plan_ids">,
  orgs: OrgRow[],
  latestType: Map<string, string>,
  now: number,
): string[] {
  const today = todayIST(now);
  const plans = ann.plan_ids ?? [];
  const picked = new Set(ann.org_ids ?? []);
  return orgs
    .filter((o) => plans.length === 0 || (!!o.plan_id && plans.includes(o.plan_id)))
    .filter((o) => {
      switch (ann.target) {
        case "all":
          return true;
        case "selected":
          return picked.has(o.id);
        case "expired":
          return !o.plan_expiry || o.plan_expiry < today;
        case "trial": {
          const t = latestType.get(o.id);
          return t === "free_trial" || t === "paid_trial";
        }
        default:
          return false;
      }
    })
    .map((o) => o.id);
}

/** Phones sorted by id; next ≤limit after the cursor. */
export function nextPhones(
  phones: ChunkTarget[],
  after: string | null,
  limit = SA_PUSH_PHONES_PER_PART,
): { part: ChunkTarget[]; more: boolean; total: number } {
  const sorted = [...phones].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const rest = after ? sorted.filter((p) => p.id > after) : sorted;
  return { part: rest.slice(0, limit), more: rest.length > limit, total: sorted.length };
}

export function platformPushMessage(a: Pick<PlatformAnn, "id" | "title" | "message">) {
  const one = a.message.replace(/\s+/g, " ").trim();
  const body =
    one.length > SA_PUSH_BODY_MAX ? `${one.slice(0, SA_PUSH_BODY_MAX - 1)}…` : one || a.title;
  return { title: a.title.slice(0, 80), body, url: "/app", tag: `lp-sa-${a.id.slice(0, 8)}` };
}

type Opts = {
  admin: SupabaseClient;
  uid: string;
  id: string;
  after: string | null;
  send: (batch: PushBatch) => Promise<ChunkResult>;
  now?: number;
};

async function readIn<T>(
  ids: string[],
  read: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (const part of splitChunks(ids, IDS_PER_READ)) {
    const r = await read(part);
    if (r.error) throw new Error("LP_FAILED");
    out.push(...((r.data ?? []) as T[]));
  }
  return out;
}

/** Super Admin only. One part (≤120 owner phones) of a published, live announcement. */
export async function pushToOwnersFor(opts: Opts): Promise<OwnerPushResult> {
  const { admin } = opts;
  const now = opts.now ?? Date.now();
  const { data: profile } = await admin
    .from("profiles")
    .select("role")
    .eq("user_id", opts.uid)
    .maybeSingle();
  if (profile?.role !== "super_admin") throw new Error("LP_FORBIDDEN");

  const a = await admin
    .from("announcements")
    .select("id, title, message, target, org_ids, plan_ids, status, expires_at")
    .eq("id", opts.id)
    .maybeSingle();
  if (a.error) throw new Error("LP_FAILED");
  const ann = a.data as PlatformAnn | null;
  if (!ann) throw new Error("LP_NOT_FOUND");
  if (!isPlatformAnnLive(ann, now)) throw new Error("LP_ANN_EXPIRED");

  const o = await admin
    .from("organizations")
    .select("id, plan_id, plan_expiry")
    .is("deleted_at", null)
    .limit(5000);
  if (o.error) throw new Error("LP_FAILED");
  const orgs = (o.data ?? []) as OrgRow[];

  const latestType = new Map<string, string>();
  if (ann.target === "trial" && orgs.length) {
    const hist = await readIn<{ org_id: string; type: string }>(
      orgs.map((x) => x.id),
      (part) =>
        admin
          .from("plan_history")
          .select("org_id, type")
          .in("org_id", part)
          .order("start_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(5000),
    );
    for (const h of hist) if (!latestType.has(h.org_id)) latestType.set(h.org_id, h.type);
  }

  const orgIds = orgsForAnnouncement(ann, orgs, latestType, now);
  const empty: OwnerPushResult = {
    phones: 0,
    sent: 0,
    failed: 0,
    total: 0,
    more: false,
    after: null,
  };
  if (orgIds.length === 0) return empty;

  const owners = await readIn<{ user_id: string }>(orgIds, (part) =>
    admin.from("profiles").select("user_id").eq("role", "owner").in("org_id", part).limit(5000),
  );
  if (owners.length === 0) return empty;

  const phones = await readIn<ChunkTarget>(
    owners.map((x) => x.user_id),
    (part) =>
      admin
        .from("push_subscriptions")
        .select("id, endpoint, p256dh, auth")
        .in("user_id", part)
        .limit(5000),
  );
  const next = nextPhones(phones, opts.after);
  const out: OwnerPushResult = {
    phones: next.part.length,
    sent: 0,
    failed: 0,
    total: next.total,
    more: next.more,
    after: next.part.length ? next.part[next.part.length - 1]!.id : opts.after,
  };
  if (next.part.length === 0) return { ...out, more: false };

  const message = platformPushMessage(ann);
  const go = splitChunks(next.part);
  const gone: string[] = [];
  const results = await sendInGroups(go, (p) => opts.send({ targets: p, message }));
  results.forEach((res, i) => {
    if (!res) {
      out.failed += go[i]!.length;
      return;
    }
    out.sent += res.sent;
    out.failed += res.failed;
    gone.push(...res.gone);
  });
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  return out;
}
