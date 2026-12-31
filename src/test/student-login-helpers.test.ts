import { describe, expect, it } from "vitest";
import {
  afterWrongPin,
  decideLogin,
  generatePin,
  isValidPin,
  isWeakPin,
  sameHex,
  setStudentPinInput,
  studentAuthEmail,
  studentAuthPassword,
  studentLoginInput,
  studentPinCheck,
  type LoginCandidate,
} from "@/lib/student-login-helpers";

const ID = "30000000-0000-4000-8000-000000000001";
const c = (p: Partial<LoginCandidate>): LoginCandidate => ({
  studentId: ID,
  name: "Ravi",
  library: "A",
  pinOk: false,
  failCount: 0,
  lockedUntil: null,
  ...p,
});
const NOW = Date.parse("2026-12-31T08:00:00Z");

describe("student PIN helpers (8.2a)", () => {
  it("validates PIN and input", () => {
    expect(isValidPin("123456")).toBe(true);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12a456")).toBe(false);
    const dk = "A".repeat(43);
    expect(
      studentLoginInput.parse({ phone: "+91 98765 43210", pin: "482913", deviceKey: dk }).phone,
    ).toBe("9876543210");
    // 8.4b: device key is required and must look like 32 random bytes (base64url).
    expect(() => studentLoginInput.parse({ phone: "9876543210", pin: "482913" })).toThrow();
    expect(() =>
      studentLoginInput.parse({ phone: "9876543210", pin: "482913", deviceKey: "short" }),
    ).toThrow();
    expect(() => studentLoginInput.parse({ phone: "12345", pin: "482913" })).toThrow();
    expect(() => studentLoginInput.parse({ phone: "9876543210", pin: "48291" })).toThrow();
    expect(() => setStudentPinInput.parse({ accessToken: "t", studentId: "x" })).toThrow();
  });

  it("HMAC password and pin_check: stable, 64 hex, differ by key / student / pin", async () => {
    const a = await studentAuthPassword("pepper", ID, "482913");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(await studentAuthPassword("pepper", ID, "482913")).toBe(a);
    expect(await studentAuthPassword("pepper", ID, "482914")).not.toBe(a);
    expect(await studentAuthPassword("other", ID, "482913")).not.toBe(a);
    expect(await studentAuthPassword("pepper", ID.replace(/1$/, "2"), "482913")).not.toBe(a);
    expect(await studentPinCheck("pepper", ID, "482913")).not.toBe(a);
    expect(sameHex(a, a)).toBe(true);
    expect(sameHex(a, a.slice(0, 63) + (a.endsWith("0") ? "1" : "0"))).toBe(false);
    expect(sameHex(a, a.slice(1))).toBe(false);
  });

  it("generates strong 6-digit PINs and email", () => {
    for (let i = 0; i < 200; i++) {
      const p = generatePin();
      expect(isValidPin(p)).toBe(true);
      expect(isWeakPin(p)).toBe(false);
    }
    const seq = [0.111111, 0.123456, 0.5];
    expect(generatePin(() => seq.shift()!)).toBe("500000");
    expect(isWeakPin("000000") && isWeakPin("123456") && isWeakPin("654321")).toBe(true);
    expect(studentAuthEmail(ID)).toBe(`st-${ID}@students.librarypro.app`);
  });

  it("decides login without leaking names on wrong PIN", () => {
    expect(decideLogin([c({})], NOW)).toEqual({ kind: "none" });
    expect(decideLogin([c({ pinOk: true })], NOW)).toEqual({ kind: "ok", studentId: ID });
    const two = [c({ pinOk: true }), c({ studentId: "s2", name: "Rani", pinOk: true })];
    const ch = decideLogin(two, NOW);
    expect(ch.kind).toBe("choose");
    expect(ch.kind === "choose" && ch.options.map((o) => o.name)).toEqual(["Ravi", "Rani"]);
    expect(decideLogin(two, NOW, "s2")).toEqual({ kind: "ok", studentId: "s2" });
    expect(decideLogin(two, NOW, "nope")).toEqual({ kind: "none" });
    // sibling with other PIN: only the matching one, no chooser
    expect(decideLogin([c({ pinOk: true }), c({ studentId: "s2", name: "Rani" })], NOW)).toEqual({
      kind: "ok",
      studentId: ID,
    });
  });

  it("respects locks", () => {
    const until = new Date(NOW + 60_000).toISOString();
    expect(decideLogin([c({ pinOk: true, lockedUntil: until })], NOW)).toEqual({
      kind: "locked",
      until,
    });
    expect(
      decideLogin([c({ pinOk: true, lockedUntil: new Date(NOW - 1).toISOString() })], NOW).kind,
    ).toBe("ok");
    expect(decideLogin([c({ lockedUntil: until }), c({ studentId: "s2" })], NOW)).toEqual({
      kind: "none",
    });
    expect(afterWrongPin(0, NOW)).toEqual({ failCount: 1, lockedUntil: null });
    expect(afterWrongPin(4, NOW)).toEqual({
      failCount: 5,
      lockedUntil: new Date(NOW + 300_000).toISOString(),
    });
  });
});
