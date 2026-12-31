import { describe, expect, it } from "vitest";
import {
  afterWrongPin,
  lockAfterWrong,
  PIN_FAIL_COUNT_MAX,
  pinLockMs,
} from "@/lib/student-login-helpers";
import { timeLeft } from "@/lib/student-pin-share";

const NOW = Date.parse("2026-12-31T08:00:00Z");
const MIN = 60_000;
const at = (ms: number) => new Date(NOW + ms).toISOString();

describe("escalating PIN lock (8.3)", () => {
  it("no lock for wrong PINs 1–4", () => {
    for (let f = 0; f < 4; f++)
      expect(afterWrongPin(f, NOW)).toEqual({ failCount: f + 1, lockedUntil: null });
    expect(pinLockMs(0)).toBe(0);
    expect(pinLockMs(4)).toBe(0);
  });

  it("5th → 5 min, 6th → 15, 7th → 30, 8th and later → 1 hour", () => {
    expect(afterWrongPin(4, NOW)).toEqual({ failCount: 5, lockedUntil: at(5 * MIN) });
    expect(afterWrongPin(5, NOW)).toEqual({ failCount: 6, lockedUntil: at(15 * MIN) });
    expect(afterWrongPin(6, NOW)).toEqual({ failCount: 7, lockedUntil: at(30 * MIN) });
    expect(afterWrongPin(7, NOW)).toEqual({ failCount: 8, lockedUntil: at(60 * MIN) });
    expect(afterWrongPin(8, NOW)).toEqual({ failCount: 9, lockedUntil: at(60 * MIN) });
    expect(afterWrongPin(50, NOW).lockedUntil).toBe(at(60 * MIN));
  });

  it("walks the whole ladder: waiting out a lock does not reset the count", () => {
    let fail = 0;
    let t = NOW;
    const locks: number[] = [];
    for (let i = 0; i < 9; i++) {
      const r = afterWrongPin(fail, t);
      fail = r.failCount;
      if (r.lockedUntil) {
        locks.push((Date.parse(r.lockedUntil) - t) / MIN);
        t = Date.parse(r.lockedUntil) + 1; // student waits the lock out, tries again
      }
    }
    expect(locks).toEqual([5, 15, 30, 60, 60]);
  });

  it("count stays inside the database limit (0–1000) and odd values are safe", () => {
    expect(afterWrongPin(PIN_FAIL_COUNT_MAX, NOW).failCount).toBe(PIN_FAIL_COUNT_MAX);
    expect(afterWrongPin(PIN_FAIL_COUNT_MAX, NOW).lockedUntil).toBe(at(60 * MIN));
    expect(afterWrongPin(Number.NaN, NOW)).toEqual({ failCount: 1, lockedUntil: null });
    expect(afterWrongPin(-3, NOW)).toEqual({ failCount: 1, lockedUntil: null });
  });

  it("countdown starts at once only when every login of the phone is locked", () => {
    expect(lockAfterWrong([{ lockedUntil: at(5 * MIN) }], NOW)).toBe(at(5 * MIN));
    // shared phone: sibling still open → plain "wrong PIN", no countdown, nothing leaked
    expect(lockAfterWrong([{ lockedUntil: at(5 * MIN) }, { lockedUntil: null }], NOW)).toBeNull();
    expect(lockAfterWrong([{ lockedUntil: at(5 * MIN) }, { lockedUntil: at(-1) }], NOW)).toBeNull();
    expect(
      lockAfterWrong([{ lockedUntil: at(60 * MIN) }, { lockedUntil: at(15 * MIN) }], NOW),
    ).toBe(at(15 * MIN));
    expect(lockAfterWrong([], NOW)).toBeNull();
  });

  it("countdown text fits every step", () => {
    expect(timeLeft(at(5 * MIN), NOW)).toBe("5:00");
    expect(timeLeft(at(15 * MIN), NOW)).toBe("15:00");
    expect(timeLeft(at(60 * MIN), NOW)).toBe("60:00");
    expect(timeLeft(at(60 * MIN), NOW + 1000)).toBe("59:59");
  });
});
