import { describe, expect, it } from "vitest";
import { detectPlatform } from "@/lib/install-app";

describe("detectPlatform", () => {
  it("spots iPhone", () => {
    expect(detectPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari")).toBe(
      "ios",
    );
  });
  it("spots Android", () => {
    expect(detectPlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120 Mobile")).toBe(
      "android",
    );
  });
  it("falls back to desktop", () => {
    expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120")).toBe("desktop");
  });
});
