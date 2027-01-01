import { describe, expect, it } from "vitest";
import { checkinPinInput, decideCheckinPin, PIN_LOCK_STEPS_MS } from "@/lib/student-login-helpers";
import { studentErrorCode } from "@/lib/student-pin-share";

const now = Date.parse("2027-01-01T10:00:00.000Z");
const base = { required: true, hasPin: true, pinOk: true, failCount: 0, lockedUntil: null };

describe("8.5b decideCheckinPin", () => {
  it("setting off → no PIN needed at all", () => {
    expect(
      decideCheckinPin({ ...base, required: false, hasPin: false, pinOk: false }, now),
    ).toEqual({
      kind: "skip",
    });
  });
  it("right PIN → ok, and clears an old count", () => {
    expect(decideCheckinPin(base, now)).toEqual({ kind: "ok", clear: false });
    expect(decideCheckinPin({ ...base, failCount: 3 }, now)).toEqual({ kind: "ok", clear: true });
  });
  it("no PIN → needPin, nothing counted", () => {
    expect(decideCheckinPin({ ...base, hasPin: false, pinOk: false }, now)).toEqual({
      kind: "needPin",
    });
  });
  it("wrong PIN counts in the same 5-try lock as login", () => {
    const d = decideCheckinPin({ ...base, pinOk: false, failCount: 2 }, now);
    expect(d).toEqual({ kind: "wrong", failCount: 3, lockedUntil: null });
    const fifth = decideCheckinPin({ ...base, pinOk: false, failCount: 4 }, now);
    expect(fifth).toEqual({
      kind: "wrong",
      failCount: 5,
      lockedUntil: new Date(now + PIN_LOCK_STEPS_MS[0]).toISOString(),
    });
  });
  it("locked → locked even with the right PIN; an ended lock is ignored", () => {
    const until = new Date(now + 60_000).toISOString();
    expect(decideCheckinPin({ ...base, failCount: 5, lockedUntil: until }, now)).toEqual({
      kind: "locked",
      until,
    });
    const past = new Date(now - 1).toISOString();
    expect(decideCheckinPin({ ...base, failCount: 5, lockedUntil: past }, now)).toEqual({
      kind: "ok",
      clear: true,
    });
  });
  it("PIN input is optional but must be 6 digits; new errors map", () => {
    expect(checkinPinInput.safeParse(undefined).success).toBe(true);
    expect(checkinPinInput.safeParse("123456").success).toBe(true);
    expect(checkinPinInput.safeParse("12345").success).toBe(false);
    expect(studentErrorCode(new Error("LP_BAD_PIN"))).toBe("LP_BAD_PIN");
    expect(studentErrorCode(new Error("LP_PIN_NEEDED"))).toBe("LP_PIN_NEEDED");
  });
});
