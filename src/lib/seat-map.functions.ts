import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isMissingColumn } from "@/lib/db-errors";
import { assertAllowed, checkRateLimits, requestIp } from "@/lib/rate-limit";
import type { EdgeCache } from "@/lib/reports.functions";
import {
  SEAT_MAP_CACHE_SECONDS,
  seatMapCacheUrl,
  toPublicSeatMap,
  type PublicSeatMap,
  type RawSeatMap,
  type SeatMapOrg,
} from "@/lib/seat-map-helpers";
import { serverEnv } from "@/lib/server-env";

/**
 * Step 9.1a — public free-seat map, no login (entrance QR → page, 9.1b).
 *
 * Load: a cache hit touches nothing but the Cloudflare cache. A miss = 2 small parallel
 * Supabase reads (RPC `lp_seat_map` + one library row) with the service key, then the answer
 * is cached for 60 s. So Supabase sees at most 1 miss / minute / library / Cloudflare
 * location, whatever the number of scans. Unknown branch ids are cached too (60 s), and only
 * a miss counts against the per-IP limit (library Wi-Fi = many students on one IP, and cache
 * hits are free, so they are never limited).
 */

export type SeatMapResponse = { map: PublicSeatMap; builtAt: number; cached: boolean };

type Cached = { builtAt: number; map: PublicSeatMap | null };

const todayIST = (now: number) => new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);

async function edgeCache(): Promise<EdgeCache | null> {
  try {
    const c = (globalThis as { caches?: { open?: (n: string) => Promise<EdgeCache> } }).caches;
    return c?.open ? await c.open("lp-seat-map") : null;
  } catch {
    return null;
  }
}

async function adminClient(): Promise<SupabaseClient> {
  const url =
    (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
    (await serverEnv("VITE_SUPABASE_URL"));
  const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export const getPublicSeatMap = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ branchId: z.string().uuid() }).parse(input))
  .handler(async ({ data }): Promise<SeatMapResponse> =>
    servePublicSeatMap({
      branchId: data.branchId,
      cache: await edgeCache(),
      admin: adminClient,
      beforeMiss: async () =>
        assertAllowed(
          await checkRateLimits([
            { name: "RL_IP", scope: "seat-map-ip", value: await requestIp() },
          ]),
        ),
    }),
  );

/** Library row for the open / closed note; before the 8.8a SQL `suspend_keep_on` is missing. */
async function readOrg(admin: SupabaseClient, branchId: string) {
  const run = (cols: string) =>
    admin.from("branches").select(`org:organizations(${cols})`).eq("id", branchId).maybeSingle();
  let res = await run("suspended, plan_expiry, suspend_keep_on");
  if (res.error && isMissingColumn(res.error, "suspend_keep_on"))
    res = await run("suspended, plan_expiry");
  if (res.error) throw new Error("LP_SEAT_MAP_FAILED");
  return ((res.data as { org?: SeatMapOrg | null } | null)?.org ?? null) as SeatMapOrg | null;
}

/** The whole job. Exported for tests (fake client + fake cache). */
export async function servePublicSeatMap(opts: {
  branchId: string;
  cache: EdgeCache | null;
  admin: () => Promise<SupabaseClient>;
  beforeMiss?: () => Promise<void>;
  now?: () => number;
}): Promise<SeatMapResponse> {
  const clock = opts.now ?? Date.now;
  const key = new Request(seatMapCacheUrl(opts.branchId));
  if (opts.cache) {
    try {
      const hit = await opts.cache.match(key);
      if (hit) {
        const body = (await hit.json()) as Cached;
        if (!body.map) throw new Error("LP_NOT_FOUND");
        return { map: body.map, builtAt: body.builtAt, cached: true };
      }
    } catch (e) {
      if (e instanceof Error && e.message === "LP_NOT_FOUND") throw e;
      console.warn("seat map: cache read failed", e);
    }
  }

  await opts.beforeMiss?.();
  const admin = await opts.admin();
  const [rpc, org] = await Promise.all([
    admin.rpc("lp_seat_map", { p_branch: opts.branchId }),
    readOrg(admin, opts.branchId),
  ]);
  const builtAt = clock();
  let map: PublicSeatMap | null = null;
  if (rpc.error) {
    if (!String(rpc.error.message ?? "").includes("LP_NOT_FOUND"))
      throw new Error("LP_SEAT_MAP_FAILED");
  } else if (rpc.data) {
    map = toPublicSeatMap(rpc.data as RawSeatMap, org, todayIST(builtAt));
  }

  if (opts.cache) {
    try {
      await opts.cache.put(
        key,
        new Response(JSON.stringify({ builtAt, map } satisfies Cached), {
          headers: {
            "content-type": "application/json",
            "cache-control": `public, max-age=${SEAT_MAP_CACHE_SECONDS}`,
          },
        }),
      );
    } catch (e) {
      console.warn("seat map: cache write failed", e);
    }
  }
  if (!map) throw new Error("LP_NOT_FOUND");
  return { map, builtAt, cached: false };
}
