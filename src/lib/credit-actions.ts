import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BALANCE_FIELDS, type BalanceRow, type PaymentMode } from "@/lib/booking-helpers";
import { planPayments } from "@/lib/credit-helpers";
import { getSupabase } from "@/lib/supabase";

type PayRow = {
  id: string;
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
    .select("id, branch_id, student_id, amount, mode, paid_on")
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

/**
 * Refunds `amount` from a booking's payments: whole rows are deleted, the last
 * one is reduced. Collected totals then show only money the library kept.
 * Owner only (RLS). Returns the amount refunded.
 */
export async function refundPaid(
  supabase: SupabaseClient,
  p: { bookingId: string; amount: number },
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
  return plan.covered;
}
