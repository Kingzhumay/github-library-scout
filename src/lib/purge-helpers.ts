import { RECYCLE_DAYS, purgeDaysLeft } from "@/lib/student-helpers";

/**
 * Step 14B: deleted students are removed for good RECYCLE_DAYS (30) after deletion.
 * The owner gets an in-app reminder (bell + banner) 10, 5 and 2 days before.
 */
export const REMINDER_STAGES = [10, 5, 2] as const;
export type ReminderStage = (typeof REMINDER_STAGES)[number];

/** Most students removed per purge run (the next app open continues). */
export const PURGE_BATCH = 200;

/** Students deleted before this moment are due for purge. */
export function purgeCutoff(now: Date = new Date()): string {
  return new Date(now.getTime() - RECYCLE_DAYS * 86400000).toISOString();
}

/** Students deleted before this moment are within the reminder window (≤ 10 days left). */
export function reminderCutoff(now: Date = new Date()): string {
  return new Date(now.getTime() - (RECYCLE_DAYS - REMINDER_STAGES[0]) * 86400000).toISOString();
}

/** 10 → 5 → 2: the smallest stage that still covers daysLeft, or null when > 10 days. */
export function reminderStage(daysLeft: number): ReminderStage | null {
  let stage: ReminderStage | null = null;
  for (const s of REMINDER_STAGES) if (daysLeft <= s) stage = s;
  return stage;
}

export type PurgeReminder = {
  stage: ReminderStage;
  /** Days until the first of these students is removed (0 = today). */
  daysLeft: number;
  /** Students that will be removed within 10 days. */
  count: number;
  /** Changes when a different student becomes the next one due, so "Later" resets. */
  key: string;
};

/**
 * Reminder for the recycle bin, or null when nothing is due within 10 days or a backup
 * taken on this phone after the newest of those deletions already contains them.
 */
export function buildPurgeReminder(
  deleted: { deleted_at: string | null }[],
  lastBackup: Date | null,
  now: Date = new Date(),
): PurgeReminder | null {
  const soon = deleted
    .map((s) => s.deleted_at)
    .filter((d): d is string => !!d)
    .map((d) => ({ d, left: purgeDaysLeft(d, now) }))
    .filter((x) => x.left <= REMINDER_STAGES[0]);
  if (soon.length === 0) return null;
  const newest = Math.max(...soon.map((x) => new Date(x.d).getTime()));
  if (lastBackup && lastBackup.getTime() >= newest) return null;
  const daysLeft = Math.min(...soon.map((x) => x.left));
  const stage = reminderStage(daysLeft);
  if (stage === null) return null;
  const first = soon.reduce((a, b) => (a.d <= b.d ? a : b)).d;
  return { stage, daysLeft, count: soon.length, key: `${stage}:${first}` };
}

const DISMISS = "lp:purge-reminder:";
/** Fired on window after "Later", so the banner and the bell agree. */
export const REMINDER_EVENT = "lp:purge-reminder";

export function isReminderDismissed(orgId: string, r: PurgeReminder): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(DISMISS + orgId) === r.key;
}

export function dismissReminder(orgId: string, r: PurgeReminder): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(DISMISS + orgId, r.key);
  window.dispatchEvent(new Event(REMINDER_EVENT));
}

/* The automatic purge runs at most once a day per phone and login. */
const RUN = "lp:purge-run:";

export function purgeRanToday(userId: string, today: string): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(RUN + userId) === today;
}

export function markPurgeRan(userId: string, today: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(RUN + userId, today);
}
