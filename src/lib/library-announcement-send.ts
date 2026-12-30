import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MAX_SELF_CALLS_PER_REQUEST,
  sendInGroups,
  splitChunks,
  type ChunkResult,
  type ChunkTarget,
  type PushBatch,
} from "@/lib/cron";
import { isLibAnnExpired } from "@/lib/library-announcement-helpers";

/**
 * Step 7.4c — owner taps "Send" on a library announcement → one push to every phone of that
 * library's students, in chunks of 4 (Step 7.2 chunk endpoint through the SELF binding), and
 * the result is saved on the row (pushed_at / push_sent, service key; the 7.4a guard blocks
 * owners from writing these themselves).
 *
 * Free Worker rule: one request = max 50 outside calls. This request uses ~8 fixed calls
 * (login, profile, lock, row, claim, students, result, cleanup) + 1 per 150 students + 1 per
 * chunk, so chunks are capped to stay under 50. Cloudflare also allows max 32 Worker
 * invocations per request (SELF calls count), so max MAX_SELF_CALLS_PER_REQUEST = 30 chunks
 * ≈ **120 phones per tap** (7.4d1). Phones above that are counted as `skipped` and shown to the
 * owner; 7.4d2 / 7.4d3 send the rest in new requests. Chunks go 6 at a time (faster push).
 *
 * Students have no login (and so no phone rows) until Step 8, so today the push reaches 0.
 */
export const ANN_CALL_BUDGET = 48;
export const ANN_FIXED_CALLS = 8;
export const ANN_IDS_PER_READ = 150;
export const ANN_PUSH_BODY_MAX = 200;

export type AnnSendResult = { phones: number; sent: number; failed: number; skipped: number };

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

export async function sendAnnouncementFor(opts: {
  admin: SupabaseClient;
  uid: string;
  id: string;
  send: (batch: PushBatch) => Promise<ChunkResult>;
  now?: number;
}): Promise<AnnSendResult> {
  const { admin } = opts;
  const now = opts.now ?? Date.now();
  const { data: profile } = await admin
    .from("profiles")
    .select("role, org_id")
    .eq("user_id", opts.uid)
    .maybeSingle();
  if (profile?.role !== "owner" || !profile.org_id) throw new Error("LP_FORBIDDEN");
  const orgId = profile.org_id as string;

  const w = await admin.rpc("org_writable", { o: orgId });
  if (w.error || w.data !== true) throw new Error("LP_LOCKED");

  const r = await admin
    .from("library_announcements")
    .select("id, org_id, title, message, expires_at, pushed_at")
    .eq("id", opts.id)
    .eq("org_id", orgId)
    .maybeSingle();
  if (r.error) throw new Error(missing(r.error) ? "LP_ANN_DB_MISSING" : "LP_FAILED");
  const ann = r.data as {
    id: string;
    title: string;
    message: string;
    expires_at: string | null;
    pushed_at: string | null;
  } | null;
  if (!ann) throw new Error("LP_NOT_FOUND");
  if (ann.pushed_at) throw new Error("LP_ANN_ALREADY_SENT");
  if (isLibAnnExpired(ann, now)) throw new Error("LP_ANN_EXPIRED");

  // Claim first, so two taps (or two phones) never send the same announcement twice.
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
    .eq("org_id", orgId)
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
  const out: AnnSendResult = { phones: targets.length, sent: 0, failed: 0, skipped: 0 };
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
