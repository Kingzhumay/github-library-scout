/**
 * One colour language for money everywhere:
 * income = green, expense = red, profit = green when >= 0 and red when < 0,
 * counts (subscriptions, trials) = blue / amber. Every pair works in dark mode.
 */
export const MONEY_HEX = { income: "#10b981", expense: "#f43f5e" } as const;

export const TONE = {
  income: {
    text: "text-emerald-600 dark:text-emerald-400",
    icon: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    card: "border border-emerald-500/20 bg-emerald-50/60 dark:bg-emerald-500/5",
    bar: "bg-emerald-500",
  },
  expense: {
    text: "text-rose-600 dark:text-rose-400",
    icon: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    card: "border border-rose-500/20 bg-rose-50/60 dark:bg-rose-500/5",
    bar: "bg-rose-500",
  },
  info: {
    text: "text-sky-700 dark:text-sky-300",
    icon: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
    card: "",
    bar: "bg-sky-500",
  },
  trial: {
    text: "text-amber-700 dark:text-amber-300",
    icon: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
    card: "",
    bar: "bg-amber-500",
  },
} as const;

export type Tone = keyof typeof TONE;

/** Profit or loss: green at zero or above, red below. */
export function profitTone(value: number): "income" | "expense" {
  return value >= 0 ? "income" : "expense";
}

/** Where the profit line crosses zero, as a 0..1 gradient offset (top = max). */
export function zeroOffset(values: number[]): number {
  if (values.length === 0) return 1;
  const max = Math.max(...values);
  const min = Math.min(...values);
  if (max <= 0) return 0;
  if (min >= 0) return 1;
  return max / (max - min);
}
