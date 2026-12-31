import { z } from "zod";
import {
  b64urlEncode,
  deliverPush,
  type PushMessage,
  type PushResult,
  type PushTarget,
  type VapidKeys,
} from "@/lib/web-push";

/**
 * Step 7.2 — cron foundation (no jobs yet; 7.4 / 7.5 add them).
 *
 * Free Worker rule: one request / cron run = max 10 ms CPU and 50 outside calls. One push
 * ≈ 1.6 ms CPU (7.1), so a cron run never sends pushes itself: it splits the work into chunks of
 * CHUNK_SIZE and sends each chunk to the Worker's own protected endpoint (CHUNK_PATH) through the
 * self service binding `SELF` (wrangler.jsonc). Each chunk is its own Worker request with its own
 * 10 ms. The endpoint needs header CRON_HEADER = HMAC of the VAPID private key (Worker secret),
 * so no new secret is needed and nobody outside can trigger pushes.
 */

/** Pushes per chunk request. 4 × ~1.6 ms ≈ 6.4 ms < 10 ms. Raise only after a live CPU check. */
export const CHUNK_SIZE = 4;
/**
 * Cloudflare (service bindings docs, checked 31 Dec 2026): one top-level request may run max
 * **32 Worker invocations** in total (itself + every SELF call, also nested ones); more calls
 * throw. So one request / cron run makes at most 30 SELF calls (1 spare). Chaining SELF → SELF
 * does NOT reset this: the whole chain is still the same request.
 */
export const MAX_SELF_CALLS_PER_REQUEST = 30;
/** Max chunk requests per cron run (each = 1 SELF call; see MAX_SELF_CALLS_PER_REQUEST). */
export const MAX_CHUNKS_PER_RUN = MAX_SELF_CALLS_PER_REQUEST;
/**
 * Chunks sent at the same time. Phones get the push sooner (6 chunks wait together, not one
 * by one). The caller only waits, so its own CPU stays tiny; Cloudflare lets one request keep
 * ~6 outside connections open at once (SELF calls share that), so more would only queue.
 */
export const PARALLEL_CHUNKS = 6;

/**
 * Sends `chunks` with `send`, max PARALLEL_CHUNKS at a time, results in the same order.
 * A chunk that throws → `null` in its place (the caller counts it as failed).
 */
export async function sendInGroups<T, R>(
  chunks: readonly T[],
  send: (chunk: T) => Promise<R>,
  parallel = PARALLEL_CHUNKS,
): Promise<(R | null)[]> {
  const n = Math.max(1, Math.floor(parallel));
  const out: (R | null)[] = [];
  for (let i = 0; i < chunks.length; i += n) {
    const group = chunks.slice(i, i + n);
    const res = await Promise.all(group.map((c) => send(c).catch(() => null)));
    out.push(...res);
  }
  return out;
}
export const CHUNK_PATH = "/api/lp-cron/push-chunk";
export const CRON_HEADER = "x-lp-cron-key";

/** Must match `triggers.crons` in wrangler.jsonc. 02:30 UTC = 08:00 IST, once a day. */
export const DAILY_CRON = "30 2 * * *";

export type ChunkTarget = PushTarget & { id: string };
export type PushBatch = { targets: ChunkTarget[]; message: PushMessage };
export type ChunkResult = { sent: number; failed: number; gone: string[] };

export type CronJob = {
  name: string;
  /** Cron strings this job runs on. */
  crons: string[];
  /** Builds the pushes. Reads only; never sends. `gone` = rows to delete after sending. */
  run: (ctx: { cron: string; scheduledTime: number }) => Promise<PushBatch[]>;
  /** Optional cleanup with the ids of phones that unsubscribed (one outside call). */
  cleanup?: (goneIds: string[]) => Promise<void>;
};

/**
 * Pure-job registry (stays empty). Jobs that need the Worker / Supabase (7.5 usage alert) are
 * registered in cron-worker.ts → WORKER_JOBS so this file stays free of server imports.
 */
export const CRON_JOBS: CronJob[] = [];

export function splitChunks<T>(items: readonly T[], size = CHUNK_SIZE): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/** Header value for the chunk endpoint: HMAC-SHA256(VAPID private key, fixed label). */
export async function cronKey(secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("lp-cron-chunk-v1"));
  return b64urlEncode(new Uint8Array(sig));
}

/** Same-length constant-time compare. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const b64url = z.string().regex(/^[A-Za-z0-9_-]+$/);
const chunkBody = z.object({
  targets: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        endpoint: z.string().url().startsWith("https://").max(1000),
        p256dh: b64url.min(80).max(100),
        auth: b64url.min(16).max(32),
      }),
    )
    .min(1)
    .max(CHUNK_SIZE),
  message: z.object({
    title: z.string().min(1).max(80),
    body: z.string().min(1).max(200),
    url: z.string().startsWith("/").max(200).optional(),
    tag: z.string().max(40).optional(),
  }),
});

export type RunSummary = {
  jobs: number;
  chunks: number;
  sent: number;
  failed: number;
  gone: number;
  skipped: number;
  errors: string[];
};

/**
 * One cron run: every job for this cron builds its pushes, they are split into chunks and each
 * chunk is sent with `send` (the SELF binding in the Worker). Chunks above MAX_CHUNKS_PER_RUN are
 * skipped (counted) — a later step splits very big jobs over several runs. Chunks go one after
 * another so the run's own CPU stays tiny (it only waits).
 */
export async function runCron(opts: {
  cron: string;
  scheduledTime: number;
  jobs?: CronJob[] | undefined;
  send: (batch: PushBatch) => Promise<ChunkResult>;
}): Promise<RunSummary> {
  const jobs = (opts.jobs ?? CRON_JOBS).filter((j) => j.crons.includes(opts.cron));
  const sum: RunSummary = {
    jobs: jobs.length,
    chunks: 0,
    sent: 0,
    failed: 0,
    gone: 0,
    skipped: 0,
    errors: [],
  };
  for (const job of jobs) {
    let batches: PushBatch[];
    try {
      batches = await job.run({ cron: opts.cron, scheduledTime: opts.scheduledTime });
    } catch (e) {
      sum.errors.push(`${job.name}: ${e instanceof Error ? e.message : "failed"}`);
      continue;
    }
    const gone: string[] = [];
    for (const b of batches) {
      for (const targets of splitChunks(b.targets)) {
        if (sum.chunks >= MAX_CHUNKS_PER_RUN) {
          sum.skipped += targets.length;
          continue;
        }
        sum.chunks++;
        try {
          const r = await opts.send({ targets, message: b.message });
          sum.sent += r.sent;
          sum.failed += r.failed;
          gone.push(...r.gone);
        } catch {
          sum.failed += targets.length;
        }
      }
    }
    sum.gone += gone.length;
    if (gone.length && job.cleanup) {
      try {
        await job.cleanup(gone);
      } catch (e) {
        sum.errors.push(`${job.name} cleanup: ${e instanceof Error ? e.message : "failed"}`);
      }
    }
  }
  return sum;
}

/**
 * The protected chunk endpoint. Wrong / missing key → 404 (looks like nothing is there).
 * Max CHUNK_SIZE pushes, one outside call each. Never reads or writes Supabase.
 */
export async function handleChunkRequest(
  request: Request,
  opts: {
    keys: VapidKeys | null;
    deliver?: ((t: PushTarget, m: PushMessage, k: VapidKeys) => Promise<PushResult>) | undefined;
  },
): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  if (request.method !== "POST" || !opts.keys) return json({ error: "not_found" }, 404);
  const given = request.headers.get(CRON_HEADER) ?? "";
  if (!safeEqual(given, await cronKey(opts.keys.privateKey)))
    return json({ error: "not_found" }, 404);
  let parsed: z.infer<typeof chunkBody>;
  try {
    parsed = chunkBody.parse(await request.json());
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const deliver = opts.deliver ?? ((t, m, k) => deliverPush(t, m, k));
  const m = parsed.message;
  const message: PushMessage = { title: m.title, body: m.body };
  if (m.url) message.url = m.url;
  if (m.tag) message.tag = m.tag;
  const out: ChunkResult = { sent: 0, failed: 0, gone: [] };
  for (const t of parsed.targets) {
    try {
      const r = await deliver(t, message, opts.keys);
      if (r.ok) out.sent++;
      else out.failed++;
      if (r.gone) out.gone.push(t.id);
    } catch {
      out.failed++;
    }
  }
  return json(out);
}
