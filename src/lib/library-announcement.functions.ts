import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import { readVapidKeys } from "@/lib/push-keys";
import { cronKey } from "@/lib/cron";
import { FALLBACK_SUBJECT, selfSender } from "@/lib/cron-worker";
import { assertAllowed, checkRateLimit } from "@/lib/rate-limit";
import { sendAnnouncementFor, type AnnSendResult } from "@/lib/library-announcement-send";

type Fetcher = { fetch: (input: Request) => Promise<Response> };

/** The Worker's own SELF service binding (wrangler.jsonc); null outside Cloudflare. */
async function selfBinding(): Promise<Fetcher | null> {
  try {
    const mod = "cloudflare:workers";
    const cf = (await import(/* @vite-ignore */ mod)) as { env?: { SELF?: Fetcher } };
    return cf.env?.SELF ?? null;
  } catch {
    return null;
  }
}

/** Step 7.4c — owner's "Send" on a library announcement (only on a tap, never on screen open). */
export const sendLibraryAnnouncement = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ accessToken: z.string().min(1), id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data }): Promise<AnnSendResult> => {
    const url =
      (import.meta.env["VITE_SUPABASE_URL"] as string | undefined) ??
      (await serverEnv("VITE_SUPABASE_URL"));
    const serviceKey = await serverEnv("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("LP_NOT_CONFIGURED");
    const keys = await readVapidKeys(serverEnv, () => FALLBACK_SUBJECT);
    const self = await selfBinding();
    if (!keys || !self) throw new Error("LP_PUSH_NOT_SET_UP");
    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: caller, error } = await admin.auth.getUser(data.accessToken);
    if (error || !caller.user) throw new Error("LP_UNAUTHORIZED");
    assertAllowed(await checkRateLimit("RL_USER", "ann-send", caller.user.id));
    return sendAnnouncementFor({
      admin,
      uid: caller.user.id,
      id: data.id,
      send: selfSender(self, await cronKey(keys.privateKey)),
    });
  });
