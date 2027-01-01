import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingFunction } from "@/lib/db-errors";
import {
  CHUNK_SIZE,
  MAX_SELF_CALLS_PER_REQUEST,
  sendInGroups,
  splitChunks,
  type ChunkResult,
  type ChunkTarget,
  type PushBatch,
} from "@/lib/cron";
import { isLibAnnExpired } from "@/lib/library-announcement-helpers";

/**
 * Step 7.4c / 7.4d — owner taps "Send" on a library announcement → one push to every phone of
 * that library's students, in chunks of 4 (Step 7.2 chunk endpoint through the SELF binding).
 *
 * Cloudflare allows max 32 Worker invocations per request (SELF calls count, chains too), so
 * one request sends max MAX_SELF_CALLS_PER_REQUEST = 30 chunks ≈ **120 phones** (7.4d1).
 *
 * 7.4d3: phones come from the 7.4d2 RPC `lp_ann_push_next`, which hands out the next ≤120
 * phones and moves the saved cursor in the same step (row lock), so no phone gets the same
 * announcement twice, even with two screens open. The tap sends part 1; when `more` is true the
 * owner's open screen asks for the next part (`continueAnnouncementFor`) — each part is a
 * **fresh request** with its own 32-invocation limit. Each part adds its own count
 * (`lp_ann_push_add_sent`).
 * Outside calls per request: login, profile, lock, row, next, add_sent, cleanup (7) + ≤30 chunks.
 *
 * Migration 7.4d2 not run yet (RPC missing) → the old 7.4c path (≤120 phones, rest skipped)
 * and `needsSql: true`, so the screen can say "Database update needed".
 *
 * Students have no login (and so no phone rows) until Step 8, so today the push reaches 0.
 */
export const ANN_CALL_BUDGET = 48;
/** Old path: login, profile, lock, row, next (missing), claim, students, result, cleanup. */
export const ANN_FIXED_CALLS = 9;
export const ANN_IDS_PER_READ = 150;
export const ANN_PUSH_BODY_MAX = 200;

/** Phones handed out per request (= 30 chunks × 4). Same cap as the SQL function. */
export const ANN_PHONES_PER_PART = MAX_SELF_CALLS_PER_REQUEST * CHUNK_SIZE;

export type AnnSendResult = {
  /** Phones in this part. */
  phones: number;
  sent: number;
  failed: number;
  /** Phones left out (only the old path without the 7.4d2 SQL). */
  skipped: number;
  /** More phones are waiting → the screen asks for the next part. */
  more: boolean;
  /** All phones of this announcement (push_total). */
  total: number;
  /** 7.4d2 SQL not run yet (old path used). */
  needsSql?: boolean;
};

export function annPushMessage(a: { id: string; title: string; message: string }) {
  const one = a.message.replace(/\s+/g, " ").trim();
  const body =
    one.length > ANN_PUSH_BODY_MAX ? `${one.slice(0, ANN_PUSH_BODY_MAX - 1)}…` : one || a.title;
  return {
    title: a.title.slice(0, 80),
    body,
    url: "/app/announcements",
    tag: `lp-ann-${a.id.slice(0, 8)}`,
  };
}

const missing = (e: { code?: string } | null) => e?.code === "42P01" || e?.code === "PGRST205";

type AnnRow = {
  id: string;
  org_id: string;
  title: string;
  message: string;
  expires_at: string | null;
  pushed_at: string | null;
};

type Opts = {
  admin: SupabaseClient;
  uid: string;
  id: string;
  send: (batch: PushBatch) => Promise<ChunkResult>;
  now?: number;
};

/** Owner of an active library + the announcement of that library (not expired). */
async function loadOwnAnnouncement(opts: Opts, now: number): Promise<AnnRow> {
  const { admin } = opts;
  const { data: profile } = await admin
    .from("profiles")
    .select("role, org_id")
    .eq("user_id", opts.uid)
    .maybeSingle();
  if (profile?.role !== "owner" || !profile.org_id) throw new Error("LP_FORBIDDEN");
  const orgId = profile.org_id as string;

  // 8.8a: suspended library with "Notices" kept on may still send; before that SQL → org_writable.
  let w = await admin.rpc("org_service_on", { o: orgId, svc: "announcements" });
  if (w.error && isMissingFunction(w.error)) w = await admin.rpc("org_writable", { o: orgId });
  if (w.error || w.data !== true) throw new Error("LP_LOCKED");

  const r = await admin
    .from("library_announcements")
    .select("id, org_id, title, message, expires_at, pushed_at")
    .eq("id", opts.id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (r.error) throw new Error(missing(r.error) ? "LP_ANN_DB_MISSING" : "LP_FAILED");
  const ann = r.data as AnnRow | null;
  if (!ann) throw new Error("LP_NOT_FOUND");
  if (isLibAnnExpired(ann, now)) throw new Error("LP_ANN_EXPIRED");
  return ann;
}

/** RPC not in the database / API cache yet (7.4d2 SQL not run). */
export const rpcMissing = (e: { code?: string; message?: string } | null) =>
  !!e &&
  (e.code === "PGRST202" ||
    e.code === "42883" ||
    (/lp_ann_push_next|lp_ann_push_add_sent/.test(e.message ?? "") &&
      /not find|does not exist|schema cache/i.test(e.message ?? "")));

type NextPart = { targets: ChunkTarget[]; more: boolean; done: boolean; total: number };

function isNextPart(d: unknown): d is NextPart {
  if (!d || typeof d !== "object") return false;
  const o = d as Record<string, unknown>;
  return Array.isArray(o["targets"]) && typeof o["more"] === "boolean";
}

/** Sends one part (≤120 phones), saves its count, removes dead phones. */
async function sendPart(opts: Opts, ann: AnnRow, part: NextPart): Promise<AnnSendResult> {
  const { admin } = opts;
  const targets = part.targets.slice(0, ANN_PHONES_PER_PART);
  const message = annPushMessage(ann);
  const out: AnnSendResult = {
    phones: targets.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    more: part.more,
    total: Number(part.total) || 0,
  };
  const gone: string[] = [];
  const go = splitChunks(targets);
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
  if (out.sent) await admin.rpc("lp_ann_push_add_sent", { p_ann: ann.id, p_sent: out.sent });
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  return out;
}

/** The owner's "Send" tap: starts the push and sends part 1. */
export async function sendAnnouncementFor(opts: Opts): Promise<AnnSendResult> {
  const now = opts.now ?? Date.now();
  const ann = await loadOwnAnnouncement(opts, now);
  if (ann.pushed_at) throw new Error("LP_ANN_ALREADY_SENT");

  const n = await opts.admin.rpc("lp_ann_push_next", {
    p_ann: ann.id,
    p_first: true,
    p_limit: ANN_PHONES_PER_PART,
  });
  if (n.error) {
    if (rpcMissing(n.error)) return legacySend(opts, ann, now);
    if (/LP_ANN_ALREADY_SENT/.test(n.error.message ?? "")) throw new Error("LP_ANN_ALREADY_SENT");
    throw new Error("LP_FAILED");
  }
  if (!isNextPart(n.data)) throw new Error("LP_FAILED");
  return sendPart(opts, ann, n.data);
}

/**
 * 7.4d3 — the next part (fresh request from the owner's open screen). Same checks as the tap
 * (owner, own library, plan lock, expiry). Done → `{ more: false }` with 0 phones.
 * No per-minute counter here: a big library needs many parts in a row, and each call can only
 * hand out phones that are still waiting (never the same phone twice), so spam sends nothing.
 */
export async function continueAnnouncementFor(opts: Opts): Promise<AnnSendResult> {
  const now = opts.now ?? Date.now();
  const ann = await loadOwnAnnouncement(opts, now);
  if (!ann.pushed_at) throw new Error("LP_ANN_NOT_STARTED");
  const n = await opts.admin.rpc("lp_ann_push_next", {
    p_ann: ann.id,
    p_first: false,
    p_limit: ANN_PHONES_PER_PART,
  });
  if (n.error) {
    if (rpcMissing(n.error)) throw new Error("LP_ANN_DB_MISSING");
    if (/LP_ANN_NOT_STARTED/.test(n.error.message ?? "")) throw new Error("LP_ANN_NOT_STARTED");
    throw new Error("LP_FAILED");
  }
  if (!isNextPart(n.data)) throw new Error("LP_FAILED");
  return sendPart(opts, ann, n.data);
}

/** Old 7.4c path (until the 7.4d2 SQL runs): claim, read phones, ≤120 phones, rest skipped. */
async function legacySend(opts: Opts, ann: AnnRow, now: number): Promise<AnnSendResult> {
  const { admin } = opts;
  const claim = await admin
    .from("library_announcements")
    .update({ pushed_at: new Date(now).toISOString() })
    .eq("id", ann.id)
    .is("pushed_at", null)
    .select("id");
  if (claim.error) throw new Error("LP_FAILED");
  if (!claim.data?.length) throw new Error("LP_ANN_ALREADY_SENT");

  const studs = await admin
    .from("profiles")
    .select("user_id")
    .eq("org_id", ann.org_id)
    .eq("role", "student")
    .limit(5000);
  const ids = studs.error
    ? []
    : ((studs.data ?? []) as { user_id: string }[]).map((s) => s.user_id);

  const targets: ChunkTarget[] = [];
  let reads = 0;
  for (const part of splitChunks(ids, ANN_IDS_PER_READ)) {
    reads++;
    const s = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .in("user_id", part);
    if (!s.error) targets.push(...((s.data ?? []) as ChunkTarget[]));
  }

  const maxChunks = Math.max(
    0,
    Math.min(MAX_SELF_CALLS_PER_REQUEST, ANN_CALL_BUDGET - ANN_FIXED_CALLS - reads),
  );
  const message = annPushMessage(ann);
  const out: AnnSendResult = {
    phones: targets.length,
    sent: 0,
    failed: 0,
    skipped: 0,
    more: false,
    total: targets.length,
    needsSql: true,
  };
  const gone: string[] = [];
  const chunks = splitChunks(targets);
  const go = chunks.slice(0, maxChunks);
  for (const part of chunks.slice(maxChunks)) out.skipped += part.length;
  const results = await sendInGroups(go, (part) => opts.send({ targets: part, message }));
  results.forEach((res, i) => {
    if (!res) {
      out.failed += go[i]!.length;
      return;
    }
    out.sent += res.sent;
    out.failed += res.failed;
    gone.push(...res.gone);
  });

  await admin.from("library_announcements").update({ push_sent: out.sent }).eq("id", ann.id);
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  return out;
}
