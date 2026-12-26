import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/lib/i18n";
import i18n from "i18next";
import { RestorePanel } from "@/components/layout/RestorePanel";
import { makeBackupFile } from "@/lib/backup";
import { RESTORE_GROUPS } from "@/lib/restore";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

function pick(json: unknown, name = "librarypro-backup-shiv-2026-12-26.json") {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const f = new File([JSON.stringify(json)], name, { type: "application/json" });
  fireEvent.change(input, { target: { files: [f] } });
}

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("Step 14C restore screen", () => {
  it("has every restore text in all three languages", () => {
    for (const loc of [en, hi, hinglish]) {
      for (const g of RESTORE_GROUPS) expect(loc.restore.groups[g.key].trim()).not.toBe("");
      expect(loc.restore.selectAll.trim()).not.toBe("");
    }
  });

  it("lists items with counts and Select all ticks everything", async () => {
    await i18n.changeLanguage("en");
    wrap(<RestorePanel isAdmin={false} orgId="o1" />);
    pick(
      makeBackupFile(
        { kind: "org", orgId: "o1", orgName: "Shiv" },
        {
          organizations: [{ id: "o1" }],
          branches: [{ id: "b1" }],
          students: [{ id: "s1" }, { id: "s2" }],
          bookings: [{ id: "k1" }],
          expenses: [{ id: "e1" }],
        },
        [],
        new Date("2026-12-26T05:00:00Z"),
        "t",
      ),
    );
    await screen.findByText("Students");
    expect(screen.queryByText("Libraries")).toBeNull(); // owner can't restore the library row
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Restore 4 items/ })).toBeEnabled(),
    );
  });

  it("refuses another library's backup", async () => {
    await i18n.changeLanguage("en");
    wrap(<RestorePanel isAdmin={false} orgId="o1" />);
    pick(
      makeBackupFile(
        { kind: "org", orgId: "o2", orgName: "Other" },
        { students: [{ id: "s" }] },
        [],
        new Date(),
        "t",
      ),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/another library/);
  });
});
