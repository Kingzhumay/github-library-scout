import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatINR } from "@/lib/booking-helpers";
import { MONEY_HEX, zeroOffset } from "@/lib/money-tone";

const short = (n: number) =>
  n >= 100000
    ? `${Math.round(n / 1000) / 100}L`
    : n >= 1000
      ? `${Math.round(n / 100) / 10}k`
      : String(n);

type Point = { label: string; income: number; spent: number };

const tooltipStyle = {
  borderRadius: 12,
  border: "none",
  background: "var(--card)",
  color: "var(--foreground)",
  boxShadow: "0 8px 24px rgba(0,0,0,.12)",
  fontSize: 12,
};

/** Income vs spent bars, plus a profit line underneath as an area. */
export function IncomeSpentChart({
  data,
  incomeLabel,
  spentLabel,
  profitLabel,
}: {
  data: Point[];
  incomeLabel: string;
  spentLabel: string;
  profitLabel: string;
}) {
  const withProfit = data.map((d) => ({ ...d, profit: d.income - d.spent }));
  const split = zeroOffset(withProfit.map((d) => d.profit));
  const anyLoss = withProfit.some((d) => d.profit < 0);
  return (
    <div className="space-y-3">
      <div className="text-muted-foreground flex gap-4 text-xs">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden />
          {incomeLabel}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-rose-500" aria-hidden />
          {spentLabel}
        </span>
      </div>
      <div className="h-52 w-full" role="img" aria-label={`${incomeLabel} / ${spentLabel}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={withProfit}
            margin={{ top: 8, right: 4, left: -12, bottom: 0 }}
            barGap={2}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tickFormatter={short}
              width={44}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              contentStyle={tooltipStyle}
              formatter={(v: number, name: string) => [formatINR(v), name]}
            />
            <Bar
              dataKey="income"
              name={incomeLabel}
              fill={MONEY_HEX.income}
              radius={[6, 6, 0, 0]}
              maxBarSize={18}
            />
            <Bar
              dataKey="spent"
              name={spentLabel}
              fill={MONEY_HEX.expense}
              fillOpacity={0.8}
              radius={[6, 6, 0, 0]}
              maxBarSize={18}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <span className="size-2.5 rounded-full bg-emerald-500" aria-hidden />
        {profitLabel}
        {anyLoss && <span className="ml-1 size-2.5 rounded-full bg-rose-500" aria-hidden />}
      </p>
      <div className="h-36 w-full" role="img" aria-label={profitLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={withProfit} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
            <defs>
              {/* Above zero = green (profit), below zero = red (loss). */}
              <linearGradient id="lp-profit" x1="0" x2="0" y1="0" y2="1">
                <stop offset={0} stopColor={MONEY_HEX.income} stopOpacity={0.4} />
                <stop offset={split} stopColor={MONEY_HEX.income} stopOpacity={0.05} />
                <stop offset={split} stopColor={MONEY_HEX.expense} stopOpacity={0.05} />
                <stop offset={1} stopColor={MONEY_HEX.expense} stopOpacity={0.4} />
              </linearGradient>
              <linearGradient id="lp-profit-line" x1="0" x2="0" y1="0" y2="1">
                <stop offset={split} stopColor={MONEY_HEX.income} />
                <stop offset={split} stopColor={MONEY_HEX.expense} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
            <YAxis
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tickFormatter={short}
              width={44}
            />
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v: number) => [formatINR(v), profitLabel]}
            />
            <Area
              type="monotone"
              dataKey="profit"
              name={profitLabel}
              stroke="url(#lp-profit-line)"
              strokeWidth={2.5}
              fill="url(#lp-profit)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Donut with a legend; slices with 0 are hidden. */
export function Donut({
  data,
  centerLabel,
}: {
  data: { name: string; value: number; color: string }[];
  centerLabel?: string;
}) {
  const slices = data.filter((d) => d.value > 0);
  const sum = slices.reduce((a, b) => a + b.value, 0);
  if (sum === 0) return null;
  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row">
      <div className="relative size-36 shrink-0" role="img" aria-label={centerLabel}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="name"
              innerRadius="62%"
              outerRadius="100%"
              paddingAngle={slices.length > 1 ? 2 : 0}
              stroke="none"
              isAnimationActive
            >
              {slices.map((s) => (
                <Cell key={s.name} fill={s.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={tooltipStyle}
              formatter={(v: number, n: string) => [formatINR(v), n]}
            />
          </PieChart>
        </ResponsiveContainer>
        {centerLabel && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-center text-xs font-bold">
            {centerLabel}
          </div>
        )}
      </div>
      <ul className="grid w-full gap-1.5 text-sm">
        {slices.map((s) => (
          <li key={s.name} className="flex items-center gap-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ background: s.color }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="font-semibold tabular-nums">
              {formatINR(s.value)} · {Math.round((s.value / sum) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const CHART_COLORS = [
  "var(--primary)",
  "#f59e0b",
  "#10b981",
  "#6366f1",
  "#ec4899",
  "#14b8a6",
  "#ef4444",
  "#8b5cf6",
];
