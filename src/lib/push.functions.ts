import { createServerFn } from "@tanstack/react-start";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { tokenUserId } from "@/lib/daily-report";
import { serverEnv } from "@/lib/server-env";
import { deliverPush, isPublicKey, type PushResult, type VapidKeys } from "@/lib/web-push";

/**
 * Step 7.1 — push from the Worker. VAPID keys are Worker secrets:
 *   VAPID_PUBLIC_KEY (text), VAPID_PRIVATE_KEY (secret), VAPID_SUBJECT (optional, mailto: or https:)
 * Nothing here runs when a screen opens: only when someone taps "Turn on notifications"
 * (public key) or "Send test notification".
 */
async function vapidKeys(): Promise<VapidKeys | null> {
  const publicKey = (await serverEnv("VAPID_PUBLIC_KEY"))?.trim();
  const privateKey = (await serverEnv("VAPID_PRIVATE_KEY"))?.trim();
  if (!publicKey || !privateKey || !isPublicKey(publicKey)) return null;
  let subject = (await serverEnv("VAPID_SUBJECT"))?.trim() ?? "";
  if (!/^(mailto:|https:\/\/)/.test(subject)) {
    try {
      const { getRequestUrl } = await import("@tanstack/react-start/server");
      subject = getRequestUrl().origin;
    } catch {
      subject = "https://librarypro.app";
    }
  }
  return { publicKey, privateKey, subject };
}

/** Public key for the phone's subscribe call; null = Super Admin hasn't added the keys yet. */
export const getPushPublicKey = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ publicKey: string | null }> => {
    const keys = await vapidKeys();
    return { publicKey: keys?.publicKey ?? null };
  },
);

export type TestPushResponse = { sent: number; gone: number; status: number };

export const sendTestPush = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        accessToken: z.string().min(1),
        deviceId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
        title: z.string().min(1).max(80),
        body: z.string().min(1).max(200),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<TestPushResponse> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const anon =
      (import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_PUBLISHABLE_KEY"));
    if (!url || !anon) throw new Error("LP_NOT_CONFIGURED");
    const keys = await vapidKeys();
    if (!keys) throw new Error("LP_PUSH_NOT_SET_UP");
    const uid = tokenUserId(data.accessToken);
    if (!uid) throw new Error("LP_UNAUTHORIZED");
    const db = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
    });
    return sendTestPushFor({
      db,
      uid,
      deviceId: data.deviceId,
      message: { title: data.title, body: data.body, url: "/", tag: "lp-test" },
      keys,
    });
  });

/**
 * The test push after the token is known: 1 read (own row, RLS), 1 push, and 1 delete only
 * when the phone has unsubscribed. Exported for tests.
 */
export async function sendTestPushFor(opts: {
  db: SupabaseClient;
  uid: string;
  deviceId: string;
  message: { title: string; body: string; url?: string; tag?: string };
  keys: VapidKeys;
  fetcher?: typeof fetch;
}): Promise<TestPushResponse> {
  const { db } = opts;
  const r = await db
    .from("push_subscriptions")
    .select("id,endpoint,p256dh,auth")
    .eq("user_id", opts.uid)
    .eq("device_id", opts.deviceId)
    .maybeSingle();
  if (r.error) throw new Error(r.error.code === "42P01" ? "LP_PUSH_DB_MISSING" : "LP_UNAUTHORIZED");
  const sub = r.data as { id: string; endpoint: string; p256dh: string; auth: string } | null;
  if (!sub) throw new Error("LP_NO_SUBSCRIPTION");
  let res: PushResult;
  try {
    res = await deliverPush(sub, opts.message, opts.keys, opts.fetcher);
  } catch {
    return { sent: 0, gone: 0, status: 0 };
  }
  if (res.gone) await db.from("push_subscriptions").delete().eq("id", sub.id);
  return { sent: res.ok ? 1 : 0, gone: res.gone ? 1 : 0, status: res.status };
}
