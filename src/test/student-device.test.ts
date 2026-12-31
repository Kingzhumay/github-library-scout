import { describe, expect, it } from "vitest";
import {
  DEVICE_KEY_RE,
  PHONE_MOVE_GAP_MS,
  decidePhone,
  deviceHash,
  phoneFullCount,
} from "@/lib/student-login-helpers";
import { getDeviceKey, newDeviceKey } from "@/lib/student-device";

const NOW = Date.parse("2026-12-31T13:30:00Z");
const DAY = 24 * 60 * 60 * 1000;
const A = "a".repeat(64);
const B = "b".repeat(64);

describe("8.4b device key", () => {
  it("new key = 43 base64url chars, random", () => {
    const k = newDeviceKey();
    expect(k).toMatch(DEVICE_KEY_RE);
    expect(newDeviceKey()).not.toBe(k);
  });
  it("hash = 64 hex (SHA-256), same key → same hash, never the key", async () => {
    const k = newDeviceKey();
    const h = await deviceHash(k);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(await deviceHash(k)).toBe(h);
    expect(h).not.toContain(k);
    expect(await deviceHash(newDeviceKey())).not.toBe(h);
  });
  it("getDeviceKey: made once, then reused (localStorage backup when IndexedDB is missing)", async () => {
    localStorage.clear();
    const a = await getDeviceKey();
    expect(a).toMatch(DEVICE_KEY_RE);
    expect(await getDeviceKey()).toBe(a);
  });
});

describe("8.4b decidePhone", () => {
  it("first login / after owner reset → bind", () => {
    expect(decidePhone({ storedHash: null, newHash: A, movedAt: null }, NOW)).toEqual({
      kind: "bind",
    });
    expect(
      decidePhone(
        { storedHash: null, newHash: A, movedAt: new Date(NOW - DAY).toISOString() },
        NOW,
      ),
    ).toEqual({ kind: "bind" });
  });
  it("same phone → same", () => {
    expect(decidePhone({ storedHash: A, newHash: A, movedAt: null }, NOW).kind).toBe("same");
  });
  it("new phone: never moved, or 30+ days ago → move", () => {
    expect(decidePhone({ storedHash: A, newHash: B, movedAt: null }, NOW).kind).toBe("move");
    const old = new Date(NOW - PHONE_MOVE_GAP_MS).toISOString();
    expect(decidePhone({ storedHash: A, newHash: B, movedAt: old }, NOW).kind).toBe("move");
  });
  it("second move inside 30 days → needOwner with the date it works again", () => {
    const moved = new Date(NOW - 10 * DAY).toISOString();
    expect(decidePhone({ storedHash: A, newHash: B, movedAt: moved }, NOW)).toEqual({
      kind: "needOwner",
      nextAt: new Date(NOW + 20 * DAY).toISOString(),
    });
  });
});

describe("8.4b phoneFullCount", () => {
  it("reads the 8.4a trigger message", () => {
    expect(
      phoneFullCount("LP_PHONE_FULL: this phone already has 2 student(s) of this library"),
    ).toBe(2);
    expect(phoneFullCount("LP_PHONE_FULL")).toBe(0);
    expect(phoneFullCount("duplicate key")).toBeNull();
    expect(phoneFullCount(null)).toBeNull();
  });
});
