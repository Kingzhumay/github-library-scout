import { describe, expect, it } from "vitest";
import {
  buildPurgeReminder,
  dismissReminder,
  isReminderDismissed,
  markPurgeRan,
  purgeCutoff,
  purgeRanToday,
  reminderCutoff,
  reminderStage,
} from "@/lib/purge-helpers";

const now = new Date("2026-12-26T06:00:00Z");
const daysAgo = (d: number, extraMs = 0) =>
  new Date(now.getTime() - d * 86400000 + extraMs).toISOString();

describe("recycle-bin purge (Step 14B)", () => {
  it("cutoffs are 30 and 20 days back", () => {
    expect(purgeCutoff(now)).toBe(daysAgo(30));
    expect(reminderCutoff(now)).toBe(daysAgo(20));
  });

  it("stages go 10 → 5 → 2", () => {
    expect(reminderStage(11)).toBeNull();
    expect(reminderStage(10)).toBe(10);
    expect(reminderStage(6)).toBe(10);
    expect(reminderStage(5)).toBe(5);
    expect(reminderStage(3)).toBe(5);
    expect(reminderStage(2)).toBe(2);
    expect(reminderStage(0)).toBe(2);
  });

  it("no reminder when nothing is due within 10 days", () => {
    expect(buildPurgeReminder([], null, now)).toBeNull();
    expect(buildPurgeReminder([{ deleted_at: daysAgo(19) }], null, now)).toBeNull();
    expect(buildPurgeReminder([{ deleted_at: null }], null, now)).toBeNull();
  });

  it("reminds with the nearest days left and the count", () => {
    const r = buildPurgeReminder(
      [{ deleted_at: daysAgo(20) }, { deleted_at: daysAgo(26) }, { deleted_at: daysAgo(3) }],
      null,
      now,
    );
    expect(r).toMatchObject({ stage: 5, daysLeft: 4, count: 2 });
    expect(r!.key).toBe(`5:${daysAgo(26)}`);
  });

  it("a backup taken after those deletions hides it; an older one does not", () => {
    const rows = [{ deleted_at: daysAgo(25) }];
    expect(buildPurgeReminder(rows, new Date(now.getTime() - 86400000), now)).toBeNull();
    expect(buildPurgeReminder(rows, new Date(daysAgo(28)), now)).not.toBeNull();
  });

  it("'Later' hides only the current stage", () => {
    window.localStorage.clear();
    const at10 = buildPurgeReminder([{ deleted_at: daysAgo(21) }], null, now)!;
    dismissReminder("org1", at10);
    expect(isReminderDismissed("org1", at10)).toBe(true);
    const later = new Date(now.getTime() + 5 * 86400000);
    const at5 = buildPurgeReminder([{ deleted_at: daysAgo(21) }], null, later)!;
    expect(at5.stage).toBe(5);
    expect(isReminderDismissed("org1", at5)).toBe(false);
    expect(isReminderDismissed("org2", at10)).toBe(false);
  });

  it("purge runs once a day per login", () => {
    window.localStorage.clear();
    expect(purgeRanToday("u1", "2026-12-26")).toBe(false);
    markPurgeRan("u1", "2026-12-26");
    expect(purgeRanToday("u1", "2026-12-26")).toBe(true);
    expect(purgeRanToday("u1", "2026-12-27")).toBe(false);
    expect(purgeRanToday("u2", "2026-12-26")).toBe(false);
  });
});
