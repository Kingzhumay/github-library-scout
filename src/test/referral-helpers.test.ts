import { describe, expect, it } from "vitest";
import {
  isValidRefCode,
  joinAdminUrl,
  normalizeRefCode,
  readJoinPrefill,
} from "@/lib/referral-helpers";

describe("referral codes", () => {
  it("normalises", () => {
    expect(normalizeRefCode(" ab c2 34 ")).toBe("ABC234");
    expect(isValidRefCode("abc234")).toBe(true);
  });
  it("rejects letters the DB never makes", () => {
    expect(isValidRefCode("ABC0O1")).toBe(false);
    expect(isValidRefCode("ABC23")).toBe(false);
  });
});

describe("join link round trip", () => {
  it("admin url → prefill", () => {
    const url = joinAdminUrl("https://x.app/", {
      ref: "abc234",
      libraryName: " Shiv Library ",
      ownerName: "Ravi",
      mobile: "+91 98765 43210",
      city: "Surat",
    });
    expect(url.startsWith("https://x.app/admin?join=1&ref=ABC234")).toBe(true);
    expect(readJoinPrefill(url.slice(url.indexOf("?")))).toEqual({
      ref: "ABC234",
      libraryName: "Shiv Library",
      ownerName: "Ravi",
      mobile: "9876543210",
      city: "Surat",
    });
  });
  it("bad ref dropped, non-join ignored", () => {
    expect(readJoinPrefill("?join=1&ref=bad")?.ref).toBe("");
    expect(readJoinPrefill("?ref=ABC234")).toBeNull();
  });
});
