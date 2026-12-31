import {
  CHUNK_PATH,
  CRON_HEADER,
  cronKey,
  runCron,
  type ChunkResult,
  type CronJob,
  type PushBatch,
  type RunSummary,
} from "@/lib/cron";
import { readVapidKeys } from "@/lib/push-keys";
import { usageAlertJob } from "@/lib/usage-alert-job.server";

/** Jobs the real Worker cron runs (7.5: Super Admin usage alert). Tests pass their own. */
export const WORKER_JOBS: CronJob[] = [usageAlertJob];

/** Step 7.2 — Worker glue for the cron (`scheduled`) event. Server-only. */

type Fetcher = { fetch: (input: Request) => Promise<Response> };
type CronEnv = Record<string, unknown> & { SELF?: Fetcher };

export const FALLBACK_SUBJECT = "https://librarypro.app";

function readEnv(env: CronEnv) {
  return (name: string) => {
    const v = env[name];
    return typeof v === "string" ? v : undefined;
  };
}

/** Sends one chunk to our own endpoint through the SELF service binding. */
export function selfSender(self: Fetcher, key: string) {
  return async (batch: PushBatch): Promise<ChunkResult> => {
    const res = await self.fetch(
      new Request(`https://self${CHUNK_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json", [CRON_HEADER]: key },
        body: JSON.stringify(batch),
      }),
    );
    if (!res.ok) return { sent: 0, failed: batch.targets.length, gone: [] };
    return (await res.json()) as ChunkResult;
  };
}

export async function scheduledHandler(
  controller: { cron: string; scheduledTime: number },
  env: CronEnv,
  jobs?: CronJob[],
): Promise<RunSummary | null> {
  const keys = await readVapidKeys(readEnv(env), () => FALLBACK_SUBJECT);
  if (!keys || !env.SELF) {
    console.log(
      `[lp-cron] ${controller.cron}: skipped (${!keys ? "no VAPID keys" : "no SELF binding"})`,
    );
    return null;
  }
  const summary = await runCron({
    cron: controller.cron,
    scheduledTime: controller.scheduledTime,
    jobs: jobs ?? WORKER_JOBS,
    send: selfSender(env.SELF, await cronKey(keys.privateKey)),
  });
  console.log(`[lp-cron] ${controller.cron}: ${JSON.stringify(summary)}`);
  return summary;
}
