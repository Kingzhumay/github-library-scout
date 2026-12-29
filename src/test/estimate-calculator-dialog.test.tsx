import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { EstimateCalculatorDialog } from "@/components/admin/EstimateCalculatorDialog";

const live = { libraries: 12, students: 720, databaseMB: 30, r2StorageGB: 0.02 };

beforeAll(() => {
  // Radix Slider measures itself.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage("en");
});

// First render of the big dialog can take >5 s when the whole suite runs in parallel.
describe("Estimate System Calculator popup", { timeout: 20_000 }, () => {
  it("opens with today's live numbers and updates the meters as values change", () => {
    render(<EstimateCalculatorDialog liveSnapshot={live} />);
    fireEvent.click(screen.getByRole("button", { name: /Estimate System Calculator/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const libraries = screen.getByRole("textbox", { name: "Number of libraries" });
    expect(libraries).toHaveValue("12");
    expect(screen.getByRole("textbox", { name: "Average students per library" })).toHaveValue("60");
    expect(screen.getAllByRole("progressbar")).toHaveLength(7);

    const before = screen.getByRole("progressbar", { name: "Worker requests per day" });
    const pctBefore = Number(before.getAttribute("aria-valuenow"));
    fireEvent.change(libraries, { target: { value: "1200" } });
    const after = screen.getByRole("progressbar", { name: "Worker requests per day" });
    expect(Number(after.getAttribute("aria-valuenow"))).toBeGreaterThan(pctBefore);
    expect(
      JSON.parse(localStorage.getItem("estimate-system-calculator:v1") ?? "{}").libraries,
    ).toBe(1200);

    // Reset goes back to the live numbers.
    fireEvent.click(screen.getByRole("button", { name: /^Reset$/ }));
    expect(screen.getByRole("textbox", { name: "Number of libraries" })).toHaveValue("12");
  });

  it("builds a WhatsApp report with the meters, verdict and IST time", () => {
    render(<EstimateCalculatorDialog liveSnapshot={live} />);
    fireEvent.click(screen.getByRole("button", { name: /Estimate System Calculator/ }));
    const link = screen.getByRole("link", { name: /Share on WhatsApp/ });
    const href = link.getAttribute("href") ?? "";
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    const text = decodeURIComponent(href.slice("https://wa.me/?text=".length));
    expect(text).toContain("Database size");
    expect(text).toContain("R2 photo views (Class B) per month");
    expect(text).toContain("Verdict");
    expect(text).toContain("IST");
  });

  it("shows Indian number format in presets and Hindi text when Hindi is on", async () => {
    await i18n.changeLanguage("hi");
    render(<EstimateCalculatorDialog liveSnapshot={live} />);
    fireEvent.click(screen.getByRole("button", { name: /एस्टिमेट सिस्टम कैलकुलेटर/ }));
    fireEvent.click(screen.getByRole("button", { name: "1,000 लाइब्रेरी" }));
    expect(screen.getByRole("textbox", { name: "लाइब्रेरी की संख्या" })).toHaveValue("1000");
    expect(screen.getByText("कुल छात्र").nextSibling?.textContent).toBe("60,000");
  });

  it("shows the min–max table per mode and the active % range used (Step 1.3)", async () => {
    render(<EstimateCalculatorDialog liveSnapshot={live} />);
    fireEvent.click(screen.getByRole("button", { name: /Estimate System Calculator/ }));
    const table = screen.getByTestId("mode-ranges-table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual([
      "Mode",
      "Libraries (min–max)",
      "Students (min–max)",
      "Supabase: egress / month · DB size",
      "Cloudflare: Worker requests / day",
      "Limit hit first",
      "Paid plan after that limit",
    ]);
    expect(table.textContent).not.toMatch(/Supabase requests/i);
    const rows = within(table)
      .getAllByRole("rowheader")
      .map((r) => r.textContent);
    expect(rows).toEqual(["Normal", "Medium", "Peak"]);
    expect(within(table).getAllByText(/GB egress/)).toHaveLength(3);
    expect(within(table).getAllByText(/MB DB/)).toHaveLength(3);
    // Step 1.4: plan name + official monthly price per row, and the ₹0-today note.
    expect(table.textContent).toMatch(/Supabase Pro|Cloudflare Workers Paid|R2 pay-as-you-go/);
    expect(table.textContent).toMatch(/\$25 \/ month|\$5 \/ month|No monthly fee/);
    const note = screen.getByTestId("paid-plan-price-note");
    expect(note.textContent).toContain("You pay ₹0 today");
    expect(note.textContent).toContain("29 Dec 2026");

    // Default active % is the base input; the box shows ±15 around it.
    const box = screen.getByTestId("assumptions-summary");
    expect(box.textContent).toContain("Active % range (min–max)");
    fireEvent.change(screen.getByRole("textbox", { name: "Owners and staff active each day" }), {
      target: { value: "50" },
    });
    expect(screen.getByTestId("assumptions-summary").textContent).toContain("35–65%");

    await act(() => i18n.changeLanguage("hinglish"));
    expect(screen.getByText("Har mode mein free plan ki range")).toBeInTheDocument();
    await act(() => i18n.changeLanguage("hi"));
    expect(screen.getByText("हर मोड में फ्री प्लान की रेंज")).toBeInTheDocument();
  });
});
