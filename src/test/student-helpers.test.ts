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
    expect(
      canPermanentlyDeleteStudent({ deleted_at: null, photo_path: null, thumb_path: null }),
    ).toBe(false);
    expect(
      canPermanentlyDeleteStudent({ deleted_at: "x", photo_path: null, thumb_path: null }),
    ).toBe(true);
    expect(
      canPermanentlyDeleteStudent({ deleted_at: "x", photo_path: "a.webp", thumb_path: null }),
    ).toBe(false);
  });

  it("makes a safe search pattern", () => {
    expect(searchPattern("  ")).toBeNull();
    expect(searchPattern("ravi,(x)")).toBe("%ravi x%");
  });
});
