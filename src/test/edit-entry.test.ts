import { describe, expect, it } from "vitest";
import { editEntryPreview, utrFromNote } from "@/lib/income-helpers";

describe("editEntryPreview", () => {
  it("keeps the end when nothing changes", () => {
    expect(editEntryPreview("2026-01-30", "2026-01-01", 30)).toEqual({
      end: "2026-01-30",
      shift: 0,
    });
  });
  it("adds and removes days", () => {
    expect(editEntryPreview("2026-01-30", "2026-01-01", 40)).toEqual({
      end: "2026-02-09",
      shift: 10,
    });
    expect(editEntryPreview("2026-01-30", "2026-01-01", 25)).toEqual({
      end: "2026-01-25",
      shift: -5,
    });
  });
  it("moves with a new start date", () => {
    expect(editEntryPreview("2026-01-30", "2026-01-03", 30)).toEqual({
      end: "2026-02-01",
      shift: 2,
    });
  });
  it("rejects bad input", () => {
    expect(editEntryPreview("2026-01-30", "", 30)).toBeNull();
    expect(editEntryPreview("2026-01-30", "2026-01-01", 0)).toBeNull();
    expect(editEntryPreview("2026-01-30", "2026-01-01", 1.5)).toBeNull();
  });
});

describe("utrFromNote", () => {
  it("reads the UTR written on verify", () => {
    expect(utrFromNote("UTR 123456789012 · offer")).toBe("123456789012");
    expect(utrFromNote("UTR 12345")).toBeNull();
    expect(utrFromNote(null)).toBeNull();
    expect(utrFromNote("cash")).toBeNull();
  });
});
