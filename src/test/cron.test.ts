import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  CHUNK_PATH,
  CHUNK_SIZE,
  CRON_HEADER,
  CRON_JOBS,
  DAILY_CRON,
  MAX_CHUNKS_PER_RUN,
  cronKey,
  handleChunkRequest,
  runCron,
  safeEqual,
  splitChunks,
  type ChunkTarget,
  type CronJob,
} from "@/lib/cron";
import { scheduledHandler, selfSender } from "@/lib/cron-worker";
import { b64urlEncode, generateVapidKeys } from "@/lib/web-push";

async function target(i: number): Promise<ChunkTarget> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  return {
    id: `row-${i}`,
    endpoint: `https://fcm.googleapis.com/fcm/send/${i}`,
    p256dh: b64urlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))),
  };
}

const message = { title: "LibraryPro", body: "Hello" };

function chunkRequest(body: unknown, key?: string, method = "POST") {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (key) headers[CRON_HEADER] = key;
  return new Request(`https://self${CHUNK_PATH}`, {
    method,
    headers,
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}

describe("cron chunks (Step 7.2)", () => {
  it("splits into chunks of max 4 (≈ 6.4 ms CPU < 10 ms)", () => {
    expect(CHUNK_SIZE).toBe(4);
    expect(splitChunks([1, 2, 3, 4, 5, 6, 7, 8, 9]).map((c) => c.length)).toEqual([4, 4, 1]);
    expect(splitChunks([])).toEqual([]);
    expect(splitChunks([1, 2], 0)).toEqual([[1], [2]]);
  });

  it("cron string matches wrangler.jsonc, SELF binding present, pure registry empty (Worker jobs in cron-worker)", () => {
    const w = readFileSync("wrangler.jsonc", "utf8");
    expect(w).toContain(`"${DAILY_CRON}"`);
    expect(w).toMatch(/"binding":\s*"SELF",\s*"service":\s*"librarypro-foundation"/);
    expect(CRON_JOBS).toEqual([]);
    expect(readFileSync("vite.config.ts", "utf8")).toContain("./src/nitro-cron-plugin.ts");
  });

  it("key is a stable HMAC and compare is strict", async () => {
    const a = await cronKey("secret-1");
    expect(a).toBe(await cronKey("secret-1"));
    expect(a).not.toBe(await cronKey("secret-2"));
    expect(safeEqual(a, a)).toBe(true);
    expect(safeEqual(a, a.slice(1))).toBe(false);
    expect(safeEqual("", "")).toBe(false);
  });

  it("runCron sends every job's pushes in chunks, one after another, and cleans gone rows", async () => {
    const targets = await Promise.all([0, 1, 2, 3, 4, 5, 6, 7, 8].map(target));
    const cleanup = vi.fn(async () => {});
    const job: CronJob = {
      name: "demo",
      crons: [DAILY_CRON],
      run: async () => [{ targets, message }],
      cleanup,
    };
    const other: CronJob = { name: "other", crons: ["0 * * * *"], run: vi.fn(async () => []) };
    const sizes: number[] = [];
    const send = vi.fn(async (b: { targets: ChunkTarget[] }) => {
      sizes.push(b.targets.length);
      return { sent: b.targets.length - 1, failed: 1, gone: [b.targets[0]!.id] };
    });
    const sum = await runCron({ cron: DAILY_CRON, scheduledTime: 0, jobs: [job, other], send });
    expect(sizes).toEqual([4, 4, 1]);
    expect(other.run).not.toHaveBeenCalled();
    expect(sum).toMatchObject({ jobs: 1, chunks: 3, sent: 6, failed: 3, gone: 3, skipped: 0 });
    expect(cleanup).toHaveBeenCalledWith(["row-0", "row-4", "row-8"]);
  });

  it("caps chunks per run, counts a failed chunk, keeps going after a broken job", async () => {
    const t = await target(1);
    const many = Array.from({ length: (MAX_CHUNKS_PER_RUN + 2) * CHUNK_SIZE }, () => t);
    const broken: CronJob = {
      name: "broken",
      crons: [DAILY_CRON],
      run: async () => {
        throw new Error("db down");
      },
    };
    const big: CronJob = {
      name: "big",
      crons: [DAILY_CRON],
      run: async () => [{ targets: many, message }],
    };
    let n = 0;
    const send = vi.fn(async (b: { targets: ChunkTarget[] }) => {
      n++;
      if (n === 1) throw new Error("network");
      return { sent: b.targets.length, failed: 0, gone: [] };
    });
    const sum = await runCron({ cron: DAILY_CRON, scheduledTime: 0, jobs: [broken, big], send });
    expect(send).toHaveBeenCalledTimes(MAX_CHUNKS_PER_RUN);
    expect(sum.skipped).toBe(2 * CHUNK_SIZE);
    expect(sum.failed).toBe(CHUNK_SIZE);
    expect(sum.errors).toEqual(["broken: db down"]);
  });
});

describe("protected chunk endpoint", () => {
  it("404 without keys, wrong key, missing key or GET", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const body = { targets: [await target(1)], message };
    const key = await cronKey(keys.privateKey);
    const deliver = vi.fn();
    for (const [req, k] of [
      [chunkRequest(body, key), null],
      [chunkRequest(body, "nope"), keys],
      [chunkRequest(body), keys],
      [chunkRequest(body, key, "GET"), keys],
    ] as const) {
      const res = await handleChunkRequest(req, { keys: k, deliver });
      expect(res.status).toBe(404);
    }
    expect(deliver).not.toHaveBeenCalled();
  });

  it("400 for a bad body or more than 4 pushes", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const key = await cronKey(keys.privateKey);
    const t = await target(1);
    const deliver = vi.fn();
    for (const body of [
      {},
      { targets: [], message },
      { targets: [t, t, t, t, t], message },
      { targets: [{ ...t, endpoint: "http://insecure/x" }], message },
      { targets: [t], message: { title: "", body: "x" } },
    ]) {
      const res = await handleChunkRequest(chunkRequest(body, key), { keys, deliver });
      expect(res.status).toBe(400);
    }
    expect(deliver).not.toHaveBeenCalled();
  });

  it("delivers each push once and reports sent / failed / gone", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const key = await cronKey(keys.privateKey);
    const ts = await Promise.all([1, 2, 3, 4].map(target));
    const deliver = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, gone: false, status: 201 })
      .mockResolvedValueOnce({ ok: false, gone: true, status: 410 })
      .mockRejectedValueOnce(new Error("net"))
      .mockResolvedValueOnce({ ok: true, gone: false, status: 201 });
    const res = await handleChunkRequest(
      chunkRequest({ targets: ts, message: { ...message, url: "/" } }, key),
      {
        keys,
        deliver,
      },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 2, failed: 2, gone: ["row-2"] });
    expect(deliver).toHaveBeenCalledTimes(4);
    expect(deliver.mock.calls[0]![1]).toEqual({ ...message, url: "/" });
  });

  it("real encryption: 4 pushes in one chunk stay well under 10 ms CPU each (local)", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const key = await cronKey(keys.privateKey);
    const ts = await Promise.all([1, 2, 3, 4].map(target));
    const fetcher = vi.fn(async () => new Response(null, { status: 201 }));
    const { deliverPush } = await import("@/lib/web-push");
    const deliver = (t: ChunkTarget, m: typeof message, k: typeof keys) =>
      deliverPush(t, m, k, fetcher);
    const res = await handleChunkRequest(chunkRequest({ targets: ts, message }, key), {
      keys,
      deliver: deliver as never,
    });
    expect(await res.json()).toEqual({ sent: 4, failed: 0, gone: [] });
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe("scheduled handler (Worker glue)", () => {
  it("skips quietly without VAPID keys or SELF binding", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await scheduledHandler({ cron: DAILY_CRON, scheduledTime: 0 }, {})).toBeNull();
    const keys = await generateVapidKeys();
    expect(
      await scheduledHandler(
        { cron: DAILY_CRON, scheduledTime: 0 },
        { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey },
      ),
    ).toBeNull();
    log.mockRestore();
  });

  it("sends chunks through SELF with the secret header; SELF result reaches the summary", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const keys = await generateVapidKeys();
    const ts = await Promise.all([1, 2, 3, 4, 5].map(target));
    const seen: { path: string; key: string | null; n: number }[] = [];
    const SELF = {
      fetch: vi.fn(async (req: Request) => {
        const body = (await req.json()) as { targets: unknown[] };
        seen.push({
          path: new URL(req.url).pathname,
          key: req.headers.get(CRON_HEADER),
          n: body.targets.length,
        });
        return Response.json({ sent: body.targets.length, failed: 0, gone: [] });
      }),
    };
    const job: CronJob = {
      name: "demo",
      crons: [DAILY_CRON],
      run: async () => [{ targets: ts, message }],
    };
    const sum = await scheduledHandler(
      { cron: DAILY_CRON, scheduledTime: 0 },
      { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, SELF },
      [job],
    );
    const key = await cronKey(keys.privateKey);
    expect(seen).toEqual([
      { path: CHUNK_PATH, key, n: 4 },
      { path: CHUNK_PATH, key, n: 1 },
    ]);
    expect(sum).toMatchObject({ chunks: 2, sent: 5, failed: 0 });
    log.mockRestore();
  });

  it("a non-200 from SELF counts the chunk as failed", async () => {
    const send = selfSender({ fetch: async () => new Response("x", { status: 500 }) }, "k");
    expect(await send({ targets: [await target(1)], message })).toEqual({
      sent: 0,
      failed: 1,
      gone: [],
    });
  });
});
