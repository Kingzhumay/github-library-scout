import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { serverEnv } from "@/lib/server-env";
import { readVapidKeys } from "@/lib/push-keys";
import { cronKey } from "@/lib/cron";
import { FALLBACK_SUBJECT, selfSender } from "@/lib/cron-worker";
import { assertAllowed, checkRateLimit } from "@/lib/rate-limit";
import {
  continueAnnouncementFor,
  sendAnnouncementFor,
  type AnnSendResult,
} from "@/lib/library-announcement-send";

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

const Input = z.object({ accessToken: z.string().min(1), id: z.string().uuid() });

/** Service client + caller + SELF sender (same checks for the tap and the next parts). */
async function setup(accessToken: string) {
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
  const { data: caller, error } = await admin.auth.getUser(accessToken);
  if (error || !caller.user) throw new Error("LP_UNAUTHORIZED");
  return {
    admin,
    uid: caller.user.id,
    send: selfSender(self, await cronKey(keys.privateKey)),
  };
}

/** Step 7.4c — owner's "Send" on a library announcement (only on a tap, never on screen open). */
export const sendLibraryAnnouncement = createServerFn({ method: "POST" })
  .validator((input: unknown) => Input.parse(input))
  .handler(async ({ data }): Promise<AnnSendResult> => {
    const s = await setup(data.accessToken);
    assertAllowed(await checkRateLimit("RL_USER", "ann-send", s.uid));
    return sendAnnouncementFor({ ...s, id: data.id });
  });

/**
 * Step 7.4d3 — next ≤120 phones of an announcement already sent (a fresh request, asked by the
 * owner's open announcements screen while `more` is true). Owner of the library only.
 */
export const continueLibraryAnnouncement = createServerFn({ method: "POST" })
  .validator((input: unknown) => Input.parse(input))
  .handler(async ({ data }): Promise<AnnSendResult> => {
    const s = await setup(data.accessToken);
    return continueAnnouncementFor({ ...s, id: data.id });
  });
