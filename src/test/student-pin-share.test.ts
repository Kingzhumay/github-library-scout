import { describe, expect, it } from "vitest";
import { digitsOnly, pinShareText, studentErrorCode, timeLeft } from "@/lib/student-pin-share";

describe("student pin share helpers", () => {
  it("maps server errors to known codes", () => {
    expect(studentErrorCode(new Error("x LP_BAD_LOGIN"))).toBe("LP_BAD_LOGIN");
    expect(studentErrorCode(new Error("boom"))).toBe("LP_FAILED");
    expect(studentErrorCode(null)).toBe("LP_FAILED");
  });
  it("keeps only digits up to the limit", () => {
    expect(digitsOnly("98 76-543210 9", 10)).toBe("9876543210");
    expect(digitsOnly("12a3456789", 6)).toBe("123456");
  });
  it("formats the lock countdown", () => {
    const now = Date.parse("2026-12-31T08:00:00Z");
    expect(timeLeft("2026-12-31T08:04:59Z", now)).toBe("4:59");
    expect(timeLeft("2026-12-31T07:00:00Z", now)).toBe("0:00");
  });
  it("builds the WhatsApp text with link, phone and PIN", () => {
    const txt = pinShareText({
      name: "Ravi",
      library: "Gyan Library",
      phone: "9876543210",
      pin: "482913",
      loginUrl: "https://x.app/student-login",
    });
    expect(txt).toContain("https://x.app/student-login");
    expect(txt).toContain("PIN: 482913");
    expect(txt).toContain("Phone: 9876543210");
  });
});
