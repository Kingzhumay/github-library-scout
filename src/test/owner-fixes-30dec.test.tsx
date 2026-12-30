import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { PlanChips } from "@/components/admin/PlanFeatures";
import { ExpiryTimer } from "@/components/layout/ExpiryTimer";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

describe("30 Dec owner fixes", () => {
  it("plan chips show limits + only included features", async () => {
    await i18n.changeLanguage("en");
    render(
      <PlanChips
        plan={{
          max_seats: 50,
          max_branches: 1,
          max_shifts: 2,
          features: { staff: false, expenses: true, waitlist: false },
        }}
      />,
    );
    expect(screen.getByText("Up to 50 seats")).toBeTruthy();
    expect(screen.getByText("2 shifts")).toBeTruthy();
    expect(screen.getByText("Expenses")).toBeTruthy();
    expect(screen.queryByText("Staff logins")).toBeNull();
  });

  it("plan chips render nothing when details are missing", () => {
    const { container } = render(<PlanChips plan={{}} />);
    expect(container.innerHTML).toBe("");
  });

  it("header timer has a short phone label", async () => {
    await i18n.changeLanguage("en");
    const d = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);
    render(<ExpiryTimer expiry={d} compact />);
    expect(screen.getByText(/^\d+d$/)).toBeTruthy();
    expect(screen.getByText(/days left$/)).toBeTruthy();
  });

  it("new keys exist in all 3 languages", () => {
    for (const l of [en, hi, hinglish]) {
      expect(l.students.more).toBeTruthy();
      expect(l.expiry.short_days).toContain("{{count}}");
      expect(l.planFeatures.includes).toBeTruthy();
    }
  });
});
