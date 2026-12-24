import { describe, expect, it } from "vitest";
import {
  canPermanentlyDeleteStudent,
  normalizePhone,
  purgeDaysLeft,
  searchPattern,
  studentPayload,
  validateStudent,
} from "@/lib/student-helpers";

const base = {
  name: "Ravi Kumar",
  phone: "",
  address: "",
  target_exam: "",
  joined_on: "2026-12-24",
};

describe("student helpers", () => {
  it("normalizes Indian mobile numbers", () => {
    expect(normalizePhone("98765 43210")).toBe("9876543210");
    expect(normalizePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalizePhone("")).toBe("");
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("1234567890")).toBeNull();
  });

  it("validates the student form", () => {
    expect(validateStudent(base)).toBeNull();
    expect(validateStudent({ ...base, name: " a " })).toBe("name");
    expect(validateStudent({ ...base, phone: "999" })).toBe("phone");
    expect(validateStudent({ ...base, joined_on: "" })).toBe("joined");
  });

  it("builds a clean payload", () => {
    expect(
      studentPayload({ ...base, name: "  Ravi ", phone: "+919876543210", address: " " }),
    ).toEqual({
      name: "Ravi",
      phone: "9876543210",
      address: null,
      target_exam: null,
      joined_on: "2026-12-24",
    });
  });

  it("counts recycle bin days and permanent delete rule", () => {
    const now = new Date("2026-12-24T00:00:00Z");
    expect(purgeDaysLeft("2026-12-24T00:00:00Z", now)).toBe(30);
    expect(purgeDaysLeft("2026-11-01T00:00:00Z", now)).toBe(0);
    expect(canPermanentlyDeleteStudent({ deleted_at: null })).toBe(false);
    expect(canPermanentlyDeleteStudent({ deleted_at: "x" })).toBe(true);
    expect(canPermanentlyDeleteStudent({ deleted_at: "x" })).toBe(true);
  });

  it("makes a safe search pattern", () => {
    expect(searchPattern("  ")).toBeNull();
    expect(searchPattern("ravi,(x)")).toBe("%ravi x%");
  });
});

import { isOwnPhotoKey, isUuid, photoErrorCode, photoKeys, r2ObjectUrl } from "@/lib/photo-helpers";

describe("student photo keys", () => {
  const org = "11111111-1111-1111-1111-111111111111";
  const br = "22222222-2222-2222-2222-222222222222";
  const st = "33333333-3333-3333-3333-333333333333";
  it("builds org/branch/student paths", () => {
    expect(photoKeys(org, br, st)).toEqual({
      photo: `${org}/${br}/${st}.webp`,
      thumb: `${org}/${br}/${st}_thumb.webp`,
    });
  });
  it("only trusts keys in the student's own folder", () => {
    expect(isOwnPhotoKey(`${org}/${br}/${st}_thumb.webp`, org, br, st)).toBe(true);
    expect(isOwnPhotoKey(`other/${br}/${st}.webp`, org, br, st)).toBe(false);
    expect(isOwnPhotoKey(null, org, br, st)).toBe(false);
  });
  it("makes the R2 object URL and maps errors", () => {
    expect(r2ObjectUrl("acc", "photos", "a/b.webp")).toBe(
      "https://acc.r2.cloudflarestorage.com/photos/a/b.webp",
    );
    expect(isUuid(st)).toBe(true);
    expect(isUuid("x")).toBe(false);
    expect(photoErrorCode(new Error("LP_LOCKED"))).toBe("LP_LOCKED");
    expect(photoErrorCode("boom")).toBe("LP_FAILED");
  });
});
