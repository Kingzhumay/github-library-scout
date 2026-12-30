import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BALANCE_FIELDS, type BalanceRow, type PaymentMode } from "@/lib/booking-helpers";
import { planPayments } from "@/lib/credit-helpers";
import { getSupabase } from "@/lib/supabase";

type PayRow = {
  id: string;
  invoice_no?: string | null;
  branch_id: string;
  student_id: string;
  amount: number;
  mode: PaymentMode;
  paid_on: string;
};

/** Every booking of a student (any status) with its balance, newest first. */
export function useStudentBookings(studentId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ["dues", "student-all", studentId],
    enabled: !!studentId && enabled,
    // Step 6.5 exception: money dialog (credit / refund), 1 student, only while open.
    staleTime: 30 * 1000,
    queryFn: async (): Promise<BalanceRow[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("booking_balances")
        .select(BALANCE_FIELDS)
        .eq("student_id", studentId!)
        .order("start_date", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as BalanceRow[];
    },
  });
}

async function bookingPayments(supabase: SupabaseClient, bookingId: string): Promise<PayRow[]> {
  const { data, error } = await supabase
    .from("payments")
    .select("id, branch_id, student_id, amount, mode, paid_on, invoice_no")
    .eq("booking_id", bookingId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as PayRow[];
}

/**
 * Carries `amount` of money already paid on `fromBookingId` to `toBookingId`.
 * Existing payment rows move (same invoice, same paid-on date), so totals never
 * double. Only the last row may be split; the cut-off part gets its own invoice
 * number with the original paid-on date. Owner only (RLS). Returns the amount moved.
 */
export async function moveCredit(
  supabase: SupabaseClient,
  p: {
    fromBookingId: string;
    toBookingId: string;
    amount: number;
    periodFrom: string;
    periodTo: string;
  },
): Promise<number> {
  const pays = await bookingPayments(supabase, p.fromBookingId);
  const plan = planPayments(pays, p.amount);
  const period = { period_from: p.periodFrom, period_to: p.periodTo };
  if (plan.whole.length) {
    const { error } = await supabase
      .from("payments")
      .update({ booking_id: p.toBookingId, ...period })
      .in("id", plan.whole);
    if (error) throw error;
  }
  if (plan.split) {
    const src = pays.find((x) => x.id === plan.split!.id)!;
    const { error } = await supabase
      .from("payments")
      .update({ amount: plan.split.keep })
      .eq("id", src.id);
    if (error) throw error;
    const { error: insErr } = await supabase.from("payments").insert({
      branch_id: src.branch_id,
      student_id: src.student_id,
      booking_id: p.toBookingId,
      amount: plan.split.take,
      mode: src.mode,
      paid_on: src.paid_on,
      ...period,
    });
    if (insErr) {
      // Put the money back on the original row so nothing is lost.
      await supabase
        .from("payments")
        .update({ amount: Number(src.amount) })
        .eq("id", src.id);
      throw insErr;
    }
  }
  return plan.covered;
}

export type RefundKind = "refund" | "correction";

/**
 * Writes one line to the refunds log (Analytics → Refunds). The payment rows are
 * already reduced/deleted by the caller, so totals stay right even if this fails
 * (e.g. the refunds migration hasn't run yet). Returns false on failure.
 */
export async function logRefund(
  supabase: SupabaseClient,
  r: {
    branch_id: string;
    student_id: string | null;
    booking_id: string | null;
    amount: number;
    mode: PaymentMode;
    kind: RefundKind;
    invoice_no?: string | null | undefined;
    note?: string | null | undefined;
  },
): Promise<boolean> {
  if (!(r.amount > 0)) return true;
  const { error } = await supabase.from("refunds").insert({
    branch_id: r.branch_id,
    student_id: r.student_id,
    booking_id: r.booking_id,
    amount: Math.round(r.amount * 100) / 100,
    mode: r.mode,
    kind: r.kind,
    invoice_no: r.invoice_no ?? null,
    note: r.note?.trim() || null,
  });
  return !error;
}

/**
 * Refunds `amount` from a booking's payments: whole rows are deleted, the last
 * one is reduced. Collected totals then show only money the library kept, and
 * the refund is logged for Analytics. Owner only (RLS). Returns the amount refunded.
 */
export async function refundPaid(
  supabase: SupabaseClient,
  p: { bookingId: string; amount: number; kind?: RefundKind; note?: string | null | undefined },
): Promise<number> {
  const pays = await bookingPayments(supabase, p.bookingId);
  const plan = planPayments(pays, p.amount);
  if (plan.split) {
    const { error } = await supabase
      .from("payments")
      .update({ amount: plan.split.keep })
      .eq("id", plan.split.id);
    if (error) throw error;
  }
  if (plan.whole.length) {
    const { error } = await supabase.from("payments").delete().in("id", plan.whole);
    if (error) throw error;
  }
  const first = pays.find((x) => x.id === (plan.whole[0] ?? plan.split?.id));
  if (first && plan.covered > 0) {
    await logRefund(supabase, {
      branch_id: first.branch_id,
      student_id: first.student_id,
      booking_id: p.bookingId,
      amount: plan.covered,
      mode: first.mode,
      kind: p.kind ?? "refund",
      invoice_no: first.invoice_no ?? null,
      note: p.note,
    });
  }
  return plan.covered;
}

/**
 * Fix one payment from Payment history / Analytics.
 * - refund: give `amount` back (partial reduces the row, full deletes it)
 * - correction: the payment was saved by mistake → whole row deleted
 * Both are logged so Analytics → Refunds can show them. Owner only (RLS).
 */
export async function fixPayment(
  supabase: SupabaseClient,
  pay: {
    id: string;
    branch_id: string;
    student_id: string;
    booking_id: string | null;
    amount: number;
    mode: PaymentMode;
    invoice_no: string | null;
  },
  p: {
    kind: RefundKind;
    amount: number;
    mode?: PaymentMode | undefined;
    note?: string | null | undefined;
  },
): Promise<{ amount: number; logged: boolean }> {
  const full = Math.round(Number(pay.amount) * 100) / 100;
  const amount = p.kind === "correction" ? full : Math.round(Math.min(p.amount, full) * 100) / 100;
  if (!(amount > 0)) throw new Error("INVALID_AMOUNT");
  if (amount >= full) {
    const { error } = await supabase.from("payments").delete().eq("id", pay.id);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from("payments")
      .update({ amount: Math.round((full - amount) * 100) / 100 })
      .eq("id", pay.id);
    if (error) throw error;
  }
  const logged = await logRefund(supabase, {
    branch_id: pay.branch_id,
    student_id: pay.student_id,
    booking_id: pay.booking_id,
    amount,
    mode: p.mode ?? pay.mode,
    kind: p.kind,
    invoice_no: pay.invoice_no,
    note: p.note,
  });
  return { amount, logged };
}
