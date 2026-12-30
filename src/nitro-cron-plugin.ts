import { definePlugin } from "nitro";
import { scheduledHandler } from "./lib/cron-worker";

/**
 * Step 7.2 — the Cloudflare cron (`scheduled`) event. The build (nitro, cloudflare-module) owns the
 * Worker's default export and turns `scheduled` into the "cloudflare:scheduled" hook; this plugin
 * (registered in vite.config.ts → nitro.plugins) listens to it. The hook runs inside waitUntil.
 */
type ScheduledPayload = {
  controller: { cron: string; scheduledTime: number };
  env: Record<string, unknown>;
};

export default definePlugin((nitroApp) => {
  const hooks = nitroApp.hooks as unknown as {
    hook: (name: string, fn: (p: ScheduledPayload) => Promise<unknown>) => void;
  };
  hooks.hook("cloudflare:scheduled", async ({ controller, env }) => {
    try {
      await scheduledHandler(controller, env);
    } catch (e) {
      console.error("[lp-cron] failed", e);
    }
  });
});
