import { DAILY_CRON, type ChunkTarget, type CronJob } from "@/lib/cron";
import { getUsageAlert, type AlertMeterId, type UsageAlert } from "@/lib/usage-alerts";
import type { UsageMeters } from "@/lib/usage-meters";
import type { PushMessage } from "@/lib/web-push";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

/**
 * Step 7.5 — Super Admin daily usage-alert push (first cron job, 08:00 IST).
 *
 * Once a day: one Supabase read (db size + Super Admin phones). No phone → stop (no meter calls).
 * Then the Settings meters (~8 read-only API calls). Push only when a meter is ≥ 70% (Step 2
 * rules, same as the dashboard banner); nothing otherwise. The cron runs once a day, so max one
 * push per day. Tap opens Super Admin → Settings (Free plan usage).
 */

export type UsageAlertLang = "en" | "hi" | "hinglish";
/** Push text language. The Super Admin uses Hinglish; the push has no per-phone language yet. */
export const USAGE_ALERT_LANG: UsageAlertLang = "hinglish";
export const USAGE_ALERT_URL = "/admin/settings";
export const USAGE_ALERT_TAG = "lp-usage";
/** Push body max (chunk endpoint rule). */
const BODY_MAX = 200;

const DICTS = { en, hi, hinglish } as const;

export function buildUsageAlertPush(
  alert: UsageAlert,
  lang: UsageAlertLang = USAGE_ALERT_LANG,
): PushMessage {
  const d = DICTS[lang];
  const label = (id: AlertMeterId) =>
    id === "db" ? d.usage.db : ((d.usage.meters as Record<string, string>)[id] ?? id);
  const list = alert.items.map((i) => `${label(i.id)} ${i.pct}%`).join(", ");
  const title = alert.level === "red" ? d.usageAlert.redTitle : d.usageAlert.amberTitle;
  let body = d.usageAlert.list.replace("{{list}}", list);
  if (body.length > BODY_MAX) body = `${body.slice(0, BODY_MAX - 1)}…`;
  return { title: title.slice(0, 80), body, url: USAGE_ALERT_URL, tag: USAGE_ALERT_TAG };
}

export type UsageAlertInput = { dbBytes: number | null; targets: ChunkTarget[] };

export type UsageAlertDeps = {
  /** db size + Super Admin phones; "missing" = 7.5 SQL not run yet. */
  loadInput: () => Promise<UsageAlertInput | "missing">;
  loadMeters: () => Promise<UsageMeters>;
  deleteGone: (ids: string[]) => Promise<void>;
  log?: (msg: string) => void;
  lang?: UsageAlertLang;
};

export function createUsageAlertJob(deps: UsageAlertDeps): CronJob {
  const log = deps.log ?? ((m: string) => console.log(`[lp-cron] usage-alert: ${m}`));
  return {
    name: "usage-alert",
    crons: [DAILY_CRON],
    run: async () => {
      const input = await deps.loadInput();
      if (input === "missing") {
        log("database update needed (run 20261231060000_usage_alert_input.sql)");
        return [];
      }
      if (input.targets.length === 0) {
        log("no Super Admin phone has notifications on");
        return [];
      }
      const meters = await deps.loadMeters();
      const alert = getUsageAlert({ dbBytes: input.dbBytes, meters });
      if (!alert) {
        log("all meters below 70%");
        return [];
      }
      return [{ targets: input.targets, message: buildUsageAlertPush(alert, deps.lang) }];
    },
    cleanup: (ids) => deps.deleteGone(ids),
  };
}
