import { describe, expect, it } from "vitest";
import {
  deleteLibraryErrorCode,
  isMissingDeletedAt,
  isPurgeDue,
  nameMatches,
  purgeAt,
  restoreDaysLeft,
} from "@/lib/library-delete";

const deleted = "2026-12-01T10:00:00.000Z";

describe("library recycle bin", () => {
  it("is removed for good exactly 30 days after delete", () => {
    expect(purgeAt(deleted).toISOString()).toBe("2026-12-31T10:00:00.000Z");
    expect(isPurgeDue(deleted, new Date("2026-12-31T09:59:59Z"))).toBe(false);
    expect(isPurgeDue(deleted, new Date("2026-12-31T10:00:00Z"))).toBe(true);
    expect(isPurgeDue(null)).toBe(false);
  });

  it("counts whole days left to restore", () => {
    expect(restoreDaysLeft(deleted, new Date("2026-12-01T10:00:00Z"))).toBe(30);
    expect(restoreDaysLeft(deleted, new Date("2026-12-30T11:00:00Z"))).toBe(1);
    expect(restoreDaysLeft(deleted, new Date("2027-01-05T00:00:00Z"))).toBe(0);
  });

  it("confirm needs the library name (case and spaces ignored)", () => {
    expect(nameMatches("  sharma   library ", "Sharma Library")).toBe(true);
    expect(nameMatches("Sharma", "Sharma Library")).toBe(false);
    expect(nameMatches("   ", "Sharma Library")).toBe(false);
  });

  it("spots the missing column before the migration runs", () => {
    expect(isMissingDeletedAt({ code: "42703", message: "column does not exist" })).toBe(true);
    expect(isMissingDeletedAt({ message: "column organizations.deleted_at does not exist" })).toBe(
      true,
    );
    expect(isMissingDeletedAt({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingDeletedAt(null)).toBe(false);
  });

  it("maps server errors to known codes", () => {
    expect(deleteLibraryErrorCode(new Error("LP_PHOTOS_PENDING"))).toBe("LP_PHOTOS_PENDING");
    expect(deleteLibraryErrorCode(new Error("boom"))).toBe("LP_FAILED");
  });
});
