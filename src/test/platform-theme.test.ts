import { beforeEach, describe, expect, it } from "vitest";
import { ACCENT_KEY, THEME_KEY, applyPlatformTheme, wantedDark } from "@/lib/theme";

describe("platform theme", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
  });

  it("uses the Super Admin's light/dark when the person picked none", () => {
    applyPlatformTheme({ accent: "orange", mode: "light", resetAt: null });
    expect(wantedDark()).toBe(false);
    expect(document.documentElement.getAttribute("data-accent")).toBe("orange");
    applyPlatformTheme({ accent: "orange", mode: "dark", resetAt: null });
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("keeps personal picks until 'make everyone use this', once", () => {
    localStorage.setItem(ACCENT_KEY, "teal");
    localStorage.setItem(THEME_KEY, "dark");
    applyPlatformTheme({ accent: "orange", mode: "light", resetAt: null });
    expect(document.documentElement.getAttribute("data-accent")).toBe("teal");
    expect(wantedDark()).toBe(true);

    applyPlatformTheme({ accent: "orange", mode: "light", resetAt: "2026-12-27T06:00:00Z" });
    expect(document.documentElement.getAttribute("data-accent")).toBe("orange");
    expect(wantedDark()).toBe(false);

    // Picking again afterwards sticks: the same reset doesn't wipe it twice.
    localStorage.setItem(ACCENT_KEY, "blue");
    applyPlatformTheme({ accent: "orange", mode: "light", resetAt: "2026-12-27T06:00:00Z" });
    expect(document.documentElement.getAttribute("data-accent")).toBe("blue");
  });
});
