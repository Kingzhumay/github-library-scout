import { describe, expect, it } from "vitest";
import {
  EXPORT_PAGE,
  exportFileName,
  expensesCsv,
  fetchAllPages,
  paymentsCsv,
  studentsCsv,
  validRange,
} from "@/lib/owner-export";

const t = (k: string) => k;

describe("owner export", () => {
  it("students csv has BOM, header and blocks formulas", () => {
    const csv = studentsCsv(
      [
        {
          name: "=HACK()",
          phone: "9876543210",
          address: "Surat, Gujarat",
          target_exam: null,
          joined_on: "2026-12-01",
          status: "active",
        },
      ],
      t,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=HACK()");
    expect(csv).toContain('"Surat, Gujarat"');
    expect(csv).toContain("students.tab.active");
  });

  it("payments csv adds a total line", () => {
    const csv = paymentsCsv(
      [
        { paid_on: "2026-12-01", invoice_no: "R-1", amount: "500", mode: "cash", student: null },
        {
          paid_on: "2026-12-02",
          invoice_no: null,
          amount: 700,
          mode: "upi",
          student: { name: "A", phone: null },
        },
      ],
      t,
    );
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[3]).toContain("1200");
    expect(lines[2]).toContain("fees.upi");
  });

  it("expenses csv maps unknown categories to other", () => {
    const csv = expensesCsv(
      [{ spent_on: "2026-12-03", category: "weird", amount: 100, mode: "cash", note: "x" }],
      t,
    );
    expect(csv).toContain("expenses.cat.other");
    expect(csv.trim().split("\r\n").pop()).toContain("100");
  });

  it("pages until a short page", async () => {
    const calls: number[] = [];
    const rows = await fetchAllPages<number>(async (from) => {
      calls.push(from);
      const n = from === 0 ? EXPORT_PAGE : 3;
      return { data: Array.from({ length: n }, (_, i) => i), error: null };
    });
    expect(calls).toEqual([0, EXPORT_PAGE]);
    expect(rows).toHaveLength(EXPORT_PAGE + 3);
  });

  it("stops on error", async () => {
    await expect(
      fetchAllPages(async () => ({ data: null, error: new Error("x") })),
    ).rejects.toThrow();
  });

  it("file name and range", () => {
    expect(exportFileName("payments", "2026-12-01", "2026-12-27")).toBe(
      "librarypro-payments-2026-12-01-to-2026-12-27.csv",
    );
    expect(exportFileName("students")).toBe("librarypro-students.csv");
    expect(validRange("2026-12-01", "2026-12-27")).toBe(true);
    expect(validRange("2026-12-28", "2026-12-27")).toBe(false);
    expect(validRange("", "2026-12-27")).toBe(false);
  });
});
