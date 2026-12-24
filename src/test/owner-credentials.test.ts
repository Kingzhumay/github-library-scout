import { describe, expect, it } from "vitest";
import { createOwnerInput, generateTempPassword, ownerErrorCode } from "@/lib/owner-credentials";

const valid = {
  accessToken: "t",
  libraryName: "Gyan Library",
  ownerName: "Ravi Kumar",
  mobile: "9876543210",
  city: "Delhi",
  planId: "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  planExpiry: "2027-01-31",
};

describe("owner credentials", () => {
  it("generates Lib@ + 6 digit temporary passwords", () => {
    for (let i = 0; i < 50; i++) expect(generateTempPassword()).toMatch(/^Lib@\d{6}$/);
  });
  it("accepts valid input and rejects a bad mobile", () => {
    expect(createOwnerInput.safeParse(valid).success).toBe(true);
    expect(createOwnerInput.safeParse({ ...valid, mobile: "12345" }).success).toBe(false);
    expect(createOwnerInput.safeParse({ ...valid, planId: "x" }).success).toBe(false);
  });
  it("maps server errors to codes", () => {
    expect(ownerErrorCode(new Error("LP_FORBIDDEN"))).toBe("LP_FORBIDDEN");
    expect(ownerErrorCode(new Error("boom"))).toBe("LP_FAILED");
  });
});
