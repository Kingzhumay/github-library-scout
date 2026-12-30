import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  DAILY_REPORT_KINDS,
  edgeCacheUrl,
  istDay,
  reportViewKey,
  secondsUntilIstMidnight,
  tokenUserId,
  type DailyReportKind,
} from "@/lib/daily-report";
import { lastMonth } from "@/lib/library-insights";
import {
  buildAnalyticsData,
  buildLastMonthReport,
  type AnalyticsData,
  type LastMonthReport,
} from "@/lib/report-builders";
import { serverEnv } from "@/lib/server-env";
import { STAFF_PERMS_SELECT } from "@/lib/staff-helpers";

export type DailyReportResponse = {
  data: AnalyticsData | LastMonthReport;
  builtAt: number;
  cached: boolean;
};

export type EdgeCache = {
  match: (req: Request) => Promise<Response | undefined>;
  put: (req: Request, res: Response) => Promise<void>;
};

/** Cloudflare cache (one per data centre). Anywhere else (dev, tests) → none. */
async function edgeCache(): Promise<EdgeCache | null> {
  try {
    const c = (globalThis as { caches?: { open?: (n: string) => Promise<EdgeCache> } }).caches;
    return c?.open ? await c.open("lp-reports") : null;
  } catch {
    return null;
  }
}

/**
 * Step 6.7 — owner / staff reports built once a day and served from the Cloudflare cache.
 * The caller's own token is used for every read, so RLS decides what they see (no service key).
 * Access check = 3 tiny reads (branch, profile, staff rights, ~0.5 KB). Cache key = report +
 * branch + IST day + kind of login; it expires at IST midnight. `fresh` (Refresh) builds again
 * and replaces the cached one.
 */
export const getDailyReport = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        accessToken: z.string().min(1),
        branchId: z.string().uuid(),
        kind: z.enum(DAILY_REPORT_KINDS),
        fresh: z.boolean().optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<DailyReportResponse> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const anon =
      (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_PUBLISHABLE_KEY"));
    if (!url || !anon) throw new Error("LP_NOT_CONFIGURED");
    const uid = tokenUserId(data.accessToken);
    if (!uid) throw new Error("LP_UNAUTHORIZED");
    const db = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
    });

    return serveDailyReport({
      db,
      uid,
      branchId: data.branchId,
      kind: data.kind,
      fresh: data.fresh === true,
      cache: await edgeCache(),
    });
  });

/** The whole job after the token is known. Exported for tests (fake client + fake cache). */
export async function serveDailyReport(opts: {
  db: SupabaseClient;
  uid: string;
  branchId: string;
  kind: DailyReportKind;
  fresh: boolean;
  cache: EdgeCache | null;
  now?: () => number;
}): Promise<DailyReportResponse> {
  const { db, uid, cache } = opts;
  const clock = opts.now ?? Date.now;
  const data = { branchId: opts.branchId, kind: opts.kind, fresh: opts.fresh };
  // A bad or expired token fails these reads (PostgREST checks it); RLS hides other libraries.
  const [b, p, s] = await Promise.all([
    db.from("branches").select("id").eq("id", data.branchId).maybeSingle(),
    db.from("profiles").select("role").eq("user_id", uid).maybeSingle(),
    db.from("staff_permissions").select(STAFF_PERMS_SELECT).eq("user_id", uid).maybeSingle(),
  ]);
  if (b.error || p.error) throw new Error("LP_UNAUTHORIZED");
  if (!b.data || !p.data) throw new Error("LP_FORBIDDEN");
  const view = reportViewKey(
    (p.data as { role?: string }).role,
    s.error ? null : (s.data as Record<string, boolean> | null),
  );
  if (!view) throw new Error("LP_FORBIDDEN");

  const now = clock();
  const day = istDay(now);
  const month = data.kind === "month" ? lastMonth(day) : null;
  const key = new Request(
    edgeCacheUrl({
      kind: data.kind,
      branchId: data.branchId,
      day,
      view,
      ...(month ? { part: month.key } : {}),
    }),
  );
  if (cache && !data.fresh) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const body = (await hit.json()) as Omit<DailyReportResponse, "cached">;
        return { data: body.data, builtAt: body.builtAt, cached: true };
      }
    } catch (e) {
      console.warn("daily report: cache read failed", e);
    }
  }

  const report =
    data.kind === "analytics"
      ? await buildAnalyticsData(db, data.branchId, day)
      : await buildLastMonthReport(db, data.branchId, month!);
  const builtAt = clock();
  if (cache) {
    try {
      await cache.put(
        key,
        new Response(JSON.stringify({ builtAt, data: report }), {
          headers: {
            "content-type": "application/json",
            "cache-control": `public, max-age=${secondsUntilIstMidnight(builtAt)}`,
          },
        }),
      );
    } catch (e) {
      console.warn("daily report: cache write failed", e);
    }
  }
  return { data: report, builtAt, cached: false };
}
