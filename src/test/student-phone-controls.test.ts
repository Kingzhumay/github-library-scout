import { describe, expect, it } from "vitest";
import { resetPhonePatch, resetStudentPhoneInput } from "@/lib/student-login-helpers";
import { istDay, isStudentsPerPhone, parseStudentPhones } from "@/lib/student-phones";

describe("8.4c Reset phone patch", () => {
  const now = Date.parse("2027-01-01T10:00:00Z");
  it("unbinds the phone, stamps changed-at, raises session_version", () => {
    expect(resetPhonePatch(3, now)).toEqual({
      device_hash: null,
      phone_changed_at: "2027-01-01T10:00:00.000Z",
      session_version: 4,
    });
  });
  it("never touches phone_moved_at (a reset is not the student's own move)", () => {
    expect(Object.keys(resetPhonePatch(1, now))).not.toContain("phone_moved_at");
  });
  it("odd session_version → starts from 0", () => {
    expect(resetPhonePatch(null, now).session_version).toBe(1);
    expect(resetPhonePatch("x", now).session_version).toBe(1);
    expect(resetPhonePatch(-5, now).session_version).toBe(1);
    expect(resetPhonePatch("7", now).session_version).toBe(8);
  });
  it("input needs a token and a student uuid", () => {
    expect(
      resetStudentPhoneInput.safeParse({
        accessToken: "t",
        studentId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      }).success,
    ).toBe(true);
    expect(resetStudentPhoneInput.safeParse({ accessToken: "t", studentId: "1" }).success).toBe(
      false,
    );
    expect(
      resetStudentPhoneInput.safeParse({ studentId: "7c9e6679-7425-40de-944b-e07fc1f90ae7" })
        .success,
    ).toBe(false);
  });
});

describe("8.4c phone labels", () => {
  it("IST day: late evening UTC is the next IST day", () => {
    expect(istDay("2026-12-31T19:00:00Z")).toBe("2027-01-01");
    expect(istDay("2026-12-31T10:00:00+00:00")).toBe("2026-12-31");
    expect(istDay(null)).toBeNull();
    expect(istDay("nope")).toBeNull();
  });
  it("rows → map, bad rows skipped, shared only when true", () => {
    const m = parseStudentPhones([
      { student_id: "a", shared_phone: true, phone_changed_at: null },
      { student_id: "b", shared_phone: false, phone_changed_at: "2026-12-30T06:00:00Z" },
      { student_id: "c", shared_phone: "yes" },
      { shared_phone: true },
      null,
      7,
    ]);
    expect(m).toEqual({
      a: { shared: true, changedOn: null },
      b: { shared: false, changedOn: "2026-12-30" },
      c: { shared: false, changedOn: null },
    });
    expect(parseStudentPhones(null)).toEqual({});
    expect(parseStudentPhones({})).toEqual({});
  });
  it("students per phone only 1–3", () => {
    expect([0, 1, 2, 3, 4, "2", null].map(isStudentsPerPhone)).toEqual([
      false,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});
