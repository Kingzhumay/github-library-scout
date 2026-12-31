import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import { readVapidKeys } from "@/lib/push-keys";
import { cronKey } from "@/lib/cron";
import { FALLBACK_SUBJECT, selfSender } from "@/lib/cron-worker";
import { assertAllowed, checkRateLimit } from "@/lib/rate-limit";
import { pushToOwnersFor, type OwnerPushResult } from "@/lib/platform-announcement-push";

type Fetcher = { fetch: (input: Request) => Promise<Response> };

async function selfBinding(): Promise<Fetcher | null> {
  try {
    const mod = "cloudflare:workers";
    const cf = (await import(/* @vite-ignore */ mod)) as { env?: { SELF?: Fetcher } };
    return cf.env?.SELF ?? null;
  } catch {
    return null;
  }
}

const Input = z.object({
  accessToken: z.string().min(1),
  id: z.string().uuid(),
  /** Agla hissa: pichhle hisse ka aakhri phone id. */
  after: z.string().uuid().nullable().optional(),
});

/** Super Admin suchna / update publish → library owners ke phones par push (≤120 per call). */
export const pushAnnouncementToOwners = createServerFn({ method: "POST" })
  .validator((input: unknown) => Input.parse(input))
  .handler(async ({ data }): Promise<OwnerPushResult> => {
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
    // Pehla hissa hi gina jaata hai; agle hisse sirf bache hue phones dete hain.
    if (!data.after) assertAllowed(await checkRateLimit("RL_USER", "sa-ann-push", caller.user.id));
    return pushToOwnersFor({
      admin,
      uid: caller.user.id,
      id: data.id,
      after: data.after ?? null,
      send: selfSender(self, await cronKey(keys.privateKey)),
    });
  });
