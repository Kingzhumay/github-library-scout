import { toCsv } from "@/lib/library-insights";
import { categoryKey } from "@/lib/home-helpers";

// Owner exports (Students / Fees / Expenses). Rows are fetched only when the
// owner taps Download, in pages of 1000, and the CSV file is built on the
// phone. Nothing is saved on the server.

export const EXPORT_PAGE = 1000;
export const EXPORT_MAX_ROWS = 20000;

export type ExportKind = "students" | "payments" | "expenses";
type T = (key: string) => string;

export type ExportStudent = {
  name: string;
  phone: string | null;
  address: string | null;
  target_exam: string | null;
  joined_on: string;
  status: string;
};

export type ExportPayment = {
  paid_on: string;
  invoice_no: string | null;
  amount: number | string;
  mode: string;
  period_from?: string | null;
  period_to?: string | null;
  student: { name: string; phone: string | null } | null;
};

export type ExportExpense = {
  spent_on: string;
  category: string;
  amount: number | string;
  mode: string;
  note: string | null;
};

/** Keeps calling `page(from, to)` until a short page comes back. */
export async function fetchAllPages<R>(
  page: (from: number, to: number) => PromiseLike<{ data: R[] | null; error: unknown }>,
  max = EXPORT_MAX_ROWS,
): Promise<R[]> {
  const out: R[] = [];
  for (let from = 0; from < max; from += EXPORT_PAGE) {
    const { data, error } = await page(from, from + EXPORT_PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < EXPORT_PAGE) break;
  }
  return out;
}

const num = (v: number | string) => Number(v) || 0;

export function studentsCsv(rows: ExportStudent[], t: T): string {
  return toCsv(
    [
      t("exportCsv.col.name"),
      t("exportCsv.col.phone"),
      t("exportCsv.col.address"),
      t("exportCsv.col.exam"),
      t("exportCsv.col.joined"),
      t("exportCsv.col.status"),
    ],
    rows.map((s) => [
      s.name,
      s.phone ?? "",
      s.address ?? "",
      s.target_exam ?? "",
      s.joined_on,
      t(`students.tab.${s.status === "left" ? "left" : "active"}`),
    ]),
  );
}

export function paymentsCsv(rows: ExportPayment[], t: T): string {
  const body: unknown[][] = rows.map((p) => [
    p.paid_on,
    p.invoice_no ?? "",
    p.student?.name ?? "",
    p.student?.phone ?? "",
    num(p.amount),
    t(`fees.${p.mode === "upi" ? "upi" : "cash"}`),
    p.period_from ?? "",
    p.period_to ?? "",
  ]);
  body.push(["", "", t("exportCsv.total"), "", rows.reduce((s, p) => s + num(p.amount), 0)]);
  return toCsv(
    [
      t("exportCsv.col.date"),
      t("exportCsv.col.receipt"),
      t("exportCsv.col.name"),
      t("exportCsv.col.phone"),
      t("exportCsv.col.amount"),
      t("exportCsv.col.mode"),
      t("exportCsv.col.from"),
      t("exportCsv.col.to"),
    ],
    body,
  );
}

export function expensesCsv(rows: ExportExpense[], t: T): string {
  const body: unknown[][] = rows.map((e) => [
    e.spent_on,
    t(`expenses.cat.${categoryKey(e.category)}`),
    num(e.amount),
    t(`fees.${e.mode === "upi" ? "upi" : "cash"}`),
    e.note ?? "",
  ]);
  body.push(["", t("exportCsv.total"), rows.reduce((s, e) => s + num(e.amount), 0)]);
  return toCsv(
    [
      t("exportCsv.col.date"),
      t("exportCsv.col.category"),
      t("exportCsv.col.amount"),
      t("exportCsv.col.mode"),
      t("exportCsv.col.note"),
    ],
    body,
  );
}

/** "librarypro-fees-2026-12-01-to-2026-12-27.csv" — safe on every phone. */
export function exportFileName(kind: ExportKind, from?: string, to?: string): string {
  const range = from && to ? `-${from}-to-${to}` : "";
  return `librarypro-${kind}${range}.csv`;
}

/** True when both dates are valid YYYY-MM-DD and from ≤ to. */
export function validRange(from: string, to: string): boolean {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  return re.test(from) && re.test(to) && from <= to;
}
