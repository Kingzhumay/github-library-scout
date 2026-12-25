import { describe, expect, it } from "vitest";
import { refundTotals, type RefundRow } from "@/lib/refund-queries";

const row = (p: Partial<RefundRow>): RefundRow => ({
  id: Math.random().toString(),
  amount: 100,
  mode: "cash",
  kind: "refund",
  invoice_no: null,
  note: null,
  refunded_on: "2026-12-10",
  student: null,
  ...p,
});

describe("refundTotals", () => {
  it("splits refunds and corrections inside the range", () => {
    const r = refundTotals(
      [
        row({ amount: "300.50" }),
        row({ amount: 200, kind: "correction" }),
        row({ amount: 999, refunded_on: "2026-11-30" }),
      ],
      "2026-12-01",
      "2026-12-31",
    );
    expect(r.refunded).toBe(300.5);
    expect(r.refundCount).toBe(1);
    expect(r.corrected).toBe(200);
    expect(r.correctionCount).toBe(1);
    expect(r.rows).toHaveLength(2);
  });
});
