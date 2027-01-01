import { describe, expect, it } from "vitest";
import {
  sessionStillValid,
  studentActionInput,
  studentSessionTag,
} from "@/lib/student-login-helpers";
import { studentErrorCode } from "@/lib/student-pin-share";

const key = "test-check-key";
const id = "11111111-1111-4111-8111-111111111111";
const hash = "a".repeat(64);

describe("8.5a session tag", () => {
  it("is 64 hex, stable, and changes when session_version goes up", async () => {
    const v3 = await studentSessionTag(key, id, 3);
    expect(v3).toMatch(/^[0-9a-f]{64}$/);
    expect(await studentSessionTag(key, id, "3")).toBe(v3);
    expect(await studentSessionTag(key, id, 4)).not.toBe(v3);
    expect(await studentSessionTag("other-key", id, 3)).not.toBe(v3);
  });
  it("odd version counts as 0", async () => {
    expect(await studentSessionTag(key, id, null)).toBe(await studentSessionTag(key, id, 0));
  });
});

describe("8.5a sessionStillValid", () => {
  const ok = { gone: false, tagOk: true, storedHash: hash, hash };
  it("valid only with right tag, same phone, student not deleted", () => {
    expect(sessionStillValid(ok)).toBe(true);
    expect(sessionStillValid({ ...ok, tagOk: false })).toBe(false); // PIN reset / moved
    expect(sessionStillValid({ ...ok, storedHash: null })).toBe(false); // Reset phone
    expect(sessionStillValid({ ...ok, storedHash: "b".repeat(64) })).toBe(false); // other phone
    expect(sessionStillValid({ ...ok, gone: true })).toBe(false); // recycle bin
  });
});

describe("8.5a input + error", () => {
  it("needs token, 64-hex tag and device key", () => {
    const deviceKey = "A".repeat(43);
    expect(
      studentActionInput.safeParse({ accessToken: "t", sessionTag: hash, deviceKey }).success,
    ).toBe(true);
    expect(
      studentActionInput.safeParse({ accessToken: "t", sessionTag: "xyz", deviceKey }).success,
    ).toBe(false);
  });
  it("LP_SESSION_ENDED maps to its own message", () => {
    expect(studentErrorCode(new Error("LP_SESSION_ENDED"))).toBe("LP_SESSION_ENDED");
  });
});
