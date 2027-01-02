import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Activity,
  Calculator,
  Check,
  ChevronDown,
  Cloud,
  Copy,
  Database,
  Gauge,
  Info,
  RotateCcw,
  Share2,
  Users,
  Zap,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { PlanProfit, type ProfitSource } from "@/components/admin/PlanProfit";
import type { ResetKind } from "@/lib/usage-meters";
import {
  ACTIVITY_REQUESTS,
  CURRENT_MONTHLY_COST_INR,
  INPUT_RANGES,
  MAX_LIBRARIES,
  PAID_PLAN_PRICE_CHECKED_ON,
  calculateEstimate,
  calculateMaximumCapacity,
  calculateModeRanges,
  calculateMonthsUntilFull,
  getActiveShareRange,
  getAssumptionsSummary,
  createDefaultInputs,
  findFirstLimit,
  getMeterStatus,
  getPaidPlanPrice,
  getPaidPlans,
  getTotalStudents,
  normalizeInputs,
  scaleToLibraries,
  type ActivityLevel,
  type CurrentUsageSnapshot,
  type EstimateAssumptions,
  type EstimateInputs,
  type EstimateMeter,
  type MeterId,
  type MeterStatus,
  type MeterUnit,
  type MinMax,
  type ModeRange,
  type PaidPlan,
} from "@/lib/estimate-calculator";

const ESTIMATE_STORAGE_KEY = "estimate-system-calculator:v1";
const ACTIVITY_LEVELS: ActivityLevel[] = ["normal", "medium", "peak"];

const METER_LABELS: Record<MeterId, string> = {
  database: "meterDatabase",
  bandwidth: "meterBandwidth",
  monthlyUsers: "meterMonthlyUsers",
  workerRequests: "meterWorkerRequests",
  r2Storage: "meterR2Storage",
  r2Uploads: "meterR2Uploads",
  r2Views: "meterR2Views",
};
const UNIT_LABELS: Record<MeterUnit, string> = {
  mb: "unitMb",
  users: "unitUsers",
  gb: "unitGb",
  requests: "unitRequests",
  uploads: "unitUploads",
  views: "unitViews",
};
const RESET_LABELS: Record<ResetKind, string> = {
  never: "resetsNever",
  cycle: "resetsCycle",
  daily_utc: "resetsDailyUtc",
  monthly_utc: "resetsMonthlyUtc",
};

const BAR: Record<MeterStatus, string> = {
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-destructive",
  over: "bg-destructive",
};
const TEXT: Record<MeterStatus, string> = {
  green: "text-emerald-700 dark:text-emerald-400",
  amber: "text-amber-700 dark:text-amber-400",
  red: "text-destructive",
  over: "text-destructive",
};
const SOFT: Record<MeterStatus, string> = {
  green: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  red: "bg-destructive/10 text-destructive",
  over: "bg-destructive/10 text-destructive",
};

/** Indian grouping (1,00,000), never negative. */
function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: decimals }).format(
    Number.isFinite(value) ? Math.max(0, value) : 0,
  );
}
const decimalsFor = (unit: MeterUnit) => (unit === "mb" || unit === "gb" ? 2 : 0);

function verdictOf(meters: EstimateMeter[]): "verdictFits" | "verdictClose" | "verdictPaid" {
  const highest = findFirstLimit(meters).percentage;
  if (highest > 100) return "verdictPaid";
  if (highest >= 70) return "verdictClose";
  return "verdictFits";
}

function useEstimateT() {
  const { t } = useTranslation();
  return (key: string, values?: Record<string, string | number>) =>
    t(`estimateCalc.${key}`, values ?? {});
}
type EstimateT = ReturnType<typeof useEstimateT>;

function timeLabel(months: number | null, e: EstimateT): string {
  if (months === 0) return e("alreadyOver");
  if (months === null) return e("moreThanFiveYears");
  return e("aboutMonths", { months: formatNumber(months) });
}

function capacityLabel(libraries: number): string {
  return formatNumber(libraries);
}

function NumberBox({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string | undefined;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(Math.round(value * 100) / 100)), [value]);
  const clampTo = (n: number) => Math.min(max, Math.max(min, n));
  return (
    <div className="border-input bg-background focus-within:ring-ring flex h-9 w-28 shrink-0 items-center rounded-lg border px-2 focus-within:ring-2">
      <input
        id={id}
        aria-label={label}
        className="w-full min-w-0 bg-transparent text-right text-sm tabular-nums outline-none"
        type="text"
        inputMode={step < 1 ? "decimal" : "numeric"}
        value={draft}
        onChange={(ev) => {
          const next = ev.target.value;
          setDraft(next);
          if (next.trim() === "") return;
          const n = Number(next);
          if (Number.isFinite(n)) onChange(clampTo(n));
        }}
        onBlur={() => {
          const n = Number(draft);
          const safe = Number.isFinite(n) && draft.trim() !== "" ? clampTo(n) : value;
          onChange(safe);
          setDraft(String(safe));
        }}
      />
      {suffix ? <span className="text-muted-foreground ml-1 text-xs">{suffix}</span> : null}
    </div>
  );
}

function SliderField({
  id,
  label,
  value,
  min,
  max,
  suffix,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={`${id}-n`} className="text-sm font-medium">
          {label}
        </label>
        <NumberBox
          id={`${id}-n`}
          label={label}
          value={value}
          min={min}
          max={max}
          suffix={suffix}
          onChange={onChange}
        />
      </div>
      <Slider
        aria-label={label}
        aria-valuetext={`${formatNumber(value)}${suffix ?? ""}`}
        className="py-2"
        value={[value]}
        min={min}
        max={max}
        step={1}
        onValueChange={(v) => {
          if (v[0] !== undefined) onChange(v[0]);
        }}
      />
      <div className="text-muted-foreground flex justify-between text-[11px]" aria-hidden="true">
        <span>{formatNumber(min)}</span>
        <span>{formatNumber(max)}</span>
      </div>
    </div>
  );
}

function MeterRow({ meter }: { meter: EstimateMeter }) {
  const e = useEstimateT();
  const label = e(METER_LABELS[meter.id]);
  const unit = e(UNIT_LABELS[meter.unit]);
  const status = getMeterStatus(meter.percentage);
  const pct = Number.isFinite(meter.percentage) ? meter.percentage : 0;
  const d = decimalsFor(meter.unit);
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold">{label}</p>
        <p
          className={cn(
            "shrink-0 text-sm tabular-nums",
            TEXT[status],
            status !== "green" && "font-semibold",
          )}
        >
          {formatNumber(meter.value, d)} / {formatNumber(meter.limit, d)} {unit} ·{" "}
          {formatNumber(pct, 1)}%
        </p>
      </div>
      <div
        className="bg-muted h-2.5 overflow-hidden rounded-full"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(100, pct))}
        aria-valuetext={`${formatNumber(pct, 1)}%`}
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300 ease-out",
            BAR[status],
          )}
          style={{ width: `${Math.max(Math.min(100, pct), 2)}%` }}
        />
      </div>
      <p className="text-muted-foreground text-xs">
        {pct > 100 ? (
          <span className="text-destructive font-semibold">
            {e("overLimitBy", {
              amount: `${formatNumber(meter.value - meter.limit, d)} ${unit}`,
            })}
            {" · "}
          </span>
        ) : null}
        {e(RESET_LABELS[meter.reset])}
      </p>
    </div>
  );
}

function ComparisonCard({ activity, inputs }: { activity: ActivityLevel; inputs: EstimateInputs }) {
  const e = useEstimateT();
  const result = calculateEstimate(inputs, activity);
  const selected = inputs.activity === activity;
  return (
    <div
      className={cn("bg-background space-y-2 rounded-xl p-3", selected && "ring-primary ring-2")}
    >
      <div>
        <p className="text-sm font-semibold">{e(activity)}</p>
        <p className="text-muted-foreground text-xs">{e(`${activity}Description`)}</p>
      </div>
      {result.meters.map((m) => {
        const status = getMeterStatus(m.percentage);
        return (
          <div key={m.id} className="space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-muted-foreground truncate">{e(METER_LABELS[m.id])}</span>
              <span className={cn("tabular-nums font-semibold", TEXT[status])}>
                {formatNumber(m.percentage)}%
              </span>
            </div>
            <div className="bg-muted h-1.5 overflow-hidden rounded-full" aria-hidden="true">
              <div
                className={cn("h-full rounded-full transition-[width] duration-300", BAR[status])}
                style={{ width: `${Math.min(100, m.percentage)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** "a–b", or one number when both ends match. */
function rangeText(r: MinMax, decimals = 0, capAt?: number): string {
  const fmt = (n: number) =>
    capAt !== undefined && n >= capAt ? `${formatNumber(n, decimals)}+` : formatNumber(n, decimals);
  const lo = fmt(r.min);
  const hi = fmt(r.max);
  return lo === hi ? lo : `${lo}–${hi}`;
}

/** Step 1.3: min–max per mode (Light / Medium / Peak). Browser-only maths. */
function ModeRangesTable({ rows, low, high }: { rows: ModeRange[]; low: number; high: number }) {
  const e = useEstimateT();
  const th = "px-2 py-2 text-left align-bottom text-[11px] font-semibold whitespace-nowrap";
  const td = "px-2 py-2 align-top whitespace-nowrap tabular-nums";
  return (
    <Panel>
      <div>
        <PanelTitle icon={Gauge}>{e("rangeHeading")}</PanelTitle>
        <p className="text-muted-foreground mt-1 text-xs">{e("rangeDescription", { low, high })}</p>
      </div>
      <div className="bg-background overflow-x-auto rounded-xl">
        <table className="w-full min-w-[640px] text-xs" data-testid="mode-ranges-table">
          <thead className="text-muted-foreground border-b">
            <tr>
              <th scope="col" className={cn(th, "bg-background sticky left-0")}>
                {e("rangeColMode")}
              </th>
              <th scope="col" className={th}>
                {e("rangeColLibraries")}
              </th>
              <th scope="col" className={th}>
                {e("rangeColStudents")}
              </th>
              <th scope="col" className={th}>
                {e("rangeColSupabase")}
              </th>
              <th scope="col" className={th}>
                {e("rangeColWorker")}
              </th>
              <th scope="col" className={th}>
                {e("rangeColFirstLimit")}
              </th>
              <th scope="col" className={th}>
                {e("rangeColPaidPlan")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.activity} className="border-b last:border-b-0">
                <th
                  scope="row"
                  className={cn(td, "bg-background sticky left-0 text-left font-semibold")}
                >
                  {e(row.activity)}
                </th>
                <td className={td}>{rangeText(row.libraries, 0, MAX_LIBRARIES)}</td>
                <td className={td}>{rangeText(row.students)}</td>
                <td className={td}>
                  <span className="block">
                    {e("rangeEgress", { value: rangeText(row.egressGBPerMonth, 2) })}
                  </span>
                  <span className="text-muted-foreground block">
                    {e("rangeDb", { value: rangeText(row.databaseMB, 1) })}
                  </span>
                </td>
                <td className={td}>{rangeText(row.workerRequestsPerDay)}</td>
                <td className={cn(td, "font-semibold")}>{e(METER_LABELS[row.firstLimit])}</td>
                <td className={td}>
                  <span className="block font-semibold">{e(row.paidPlan)}</span>
                  <span className="text-muted-foreground block">{priceText(row.paidPlan, e)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground text-xs" data-testid="paid-plan-price-note">
        {e("rangePriceNote", {
          inr: CURRENT_MONTHLY_COST_INR,
          date: checkedOnText(PAID_PLAN_PRICE_CHECKED_ON),
        })}
      </p>
    </Panel>
  );
}

/** Official base price of a paid plan (Step 1.4 constants). */
function priceText(plan: PaidPlan, e: EstimateT): string {
  const price = getPaidPlanPrice(plan);
  return price.usageOnly
    ? e("rangePriceUsageOnly")
    : e("rangePricePerMonth", { usd: price.usdPerMonth });
}

function checkedOnText(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(d);
}

function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("bg-muted/40 space-y-4 rounded-2xl p-4", className)}>{children}</section>
  );
}

function PanelTitle({ icon: Icon, children }: { icon: typeof Users; children: React.ReactNode }) {
  return (
    <h3 className="text-muted-foreground flex items-center gap-2 text-xs font-semibold tracking-wider uppercase">
      <Icon className="size-4" aria-hidden="true" />
      {children}
    </h3>
  );
}

function readSaved(): unknown {
  try {
    const raw = window.localStorage.getItem(ESTIMATE_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

/**
 * Super Admin → Settings → Free plan usage: "what if" calculator. Browser-only maths.
 * With `profit` (Super Admin → Plans) it opens as the Quick comparison calculator and also
 * shows library earnings and real profit for the same values.
 */
export function EstimateCalculatorDialog({
  liveSnapshot,
  profit,
}: {
  liveSnapshot?: CurrentUsageSnapshot | undefined;
  profit?: ProfitSource;
}) {
  const e = useEstimateT();
  const uid = useId();
  const base = useMemo(() => createDefaultInputs(liveSnapshot), [liveSnapshot]);
  const [open, setOpen] = useState(false);
  const [inputs, setInputs] = useState<EstimateInputs>(base);
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");

  // On open: last saved values, otherwise today's live numbers.
  const onOpenChange = (next: boolean) => {
    if (next) {
      const saved = readSaved();
      setInputs(saved ? normalizeInputs(saved, base) : base);
      setCopy("idle");
    }
    setOpen(next);
  };

  const commit = (next: EstimateInputs) => {
    setInputs(next);
    setCopy("idle");
    try {
      window.localStorage.setItem(ESTIMATE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // storage unavailable: the calculator still works for this visit
    }
  };
  const update = (patch: Partial<EstimateInputs>) =>
    commit(normalizeInputs({ ...inputs, ...patch }, inputs));
  const updateAssumption = (key: keyof EstimateAssumptions, value: number) =>
    commit(
      normalizeInputs({ ...inputs, assumptions: { ...inputs.assumptions, [key]: value } }, inputs),
    );
  const preset = (libraries: number) => commit(scaleToLibraries(base, libraries));
  const reset = () => {
    setInputs(base);
    setCopy("idle");
    try {
      window.localStorage.removeItem(ESTIMATE_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const estimate = useMemo(() => calculateEstimate(inputs), [inputs]);
  const first = findFirstLimit(estimate.meters);
  const capacity = useMemo(() => calculateMaximumCapacity(inputs), [inputs]);
  const monthsFull = useMemo(() => calculateMonthsUntilFull(inputs), [inputs]);
  const modeRanges = useMemo(() => calculateModeRanges(inputs), [inputs]);
  const activeRange = getActiveShareRange(inputs.activeShare);
  const verdict = verdictOf(estimate.meters);
  const status = getMeterStatus(first.percentage);
  const paidPlans = getPaidPlans(estimate.meters);
  const totalStudents = getTotalStudents(inputs);
  const capText =
    capacity.libraries >= MAX_LIBRARIES
      ? e("atLeast", { value: capacityLabel(capacity.libraries) })
      : capacityLabel(capacity.libraries);

  const report = (): string => {
    const time = new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date());
    return [
      `*${e("reportTitle")}*`,
      `${e("dateTime")}: ${time} ${e("ist")}`,
      "",
      `*${e("reportInputs")}*`,
      `${e("reportLibraries")}: ${formatNumber(inputs.libraries)}`,
      `${e("reportStudentsPerLibrary")}: ${formatNumber(inputs.studentsPerLibrary)}`,
      `${e("reportTotalStudents")}: ${formatNumber(totalStudents)}`,
      `${e("reportOwners")}: ${formatNumber(inputs.owners)}`,
      `${e("reportStaffPerLibrary")}: ${formatNumber(inputs.staffPerLibrary)}`,
      `${e("reportActiveShare")}: ${formatNumber(inputs.activeShare)}%`,
      `${e("reportActivity")}: ${e(inputs.activity)}`,
      `${e("reportHistory")}: ${formatNumber(inputs.months)} ${e("unitMonths")}`,
      `${e("reportPhotoShare")}: ${formatNumber(inputs.photoShare)}%`,
      `${e("reportGrowth")}: ${formatNumber(inputs.growth)}%`,
      "",
      `*${e("reportMeter")}*`,
      ...estimate.meters.map((m) => {
        const d = decimalsFor(m.unit);
        const unit = e(UNIT_LABELS[m.unit]);
        return `${e(METER_LABELS[m.id])}: ${formatNumber(m.value, d)} / ${formatNumber(m.limit, d)} ${unit} (${formatNumber(m.percentage, 1)}%)`;
      }),
      "",
      `${e("reportVerdict")}: ${e(verdict)}`,
      `${e("reportFirstLimit")}: ${e(METER_LABELS[first.id])} (${formatNumber(first.percentage, 1)}%)`,
      `${e("reportMaximum")}: ${capText} ${e("libraries")} · ${formatNumber(capacity.students)} ${e("matchingStudents")}`,
      `${e("reportMonths")}: ${timeLabel(monthsFull, e)}`,
      ...(paidPlans.length ? [`${e("planNeeded")} ${paidPlans.map((p) => e(p)).join(", ")}`] : []),
      "",
      e("footnote"),
    ].join("\n");
  };

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(report());
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  };

  const ActivityIcon =
    inputs.activity === "peak" ? Zap : inputs.activity === "medium" ? Activity : Gauge;
  const id = (name: string) => `${uid}-${name}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        {profit ? (
          <Button variant="outline" className="min-h-11 rounded-full px-5">
            <Calculator strokeWidth={1.75} aria-hidden="true" />
            {e("quickButton")}
          </Button>
        ) : (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs"
          >
            <Calculator className="size-3.5" aria-hidden="true" />
            {e("calculatorButton")}
          </button>
        )}
      </DialogTrigger>
      <DialogContent
        closeLabel={e("close")}
        onOpenAutoFocus={(ev) => ev.preventDefault()}
        className={cn(
          "bg-card shadow-pill flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-5xl flex-col gap-0 overflow-hidden rounded-2xl border-0 p-0 sm:rounded-2xl",
          // Phones: full-height bottom sheet.
          "max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:data-[state=open]:slide-in-from-bottom",
        )}
      >
        {/* Sticky header */}
        <div className="flex items-start gap-3 border-b px-4 py-3 pr-14 sm:px-6">
          <span className="bg-primary/15 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
            <Calculator className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <DialogTitle className="text-base">
              {e(profit ? "quickTitle" : "dialogTitle")}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {e(profit ? "quickDescription" : "dialogDescription")}
            </DialogDescription>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
              {e("presets")}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => commit(base)}
              >
                <Activity className="size-4" aria-hidden="true" />
                {e("presetToday")}
              </Button>
              {[50, 200, 1_000].map((n) => (
                <Button
                  key={n}
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => preset(n)}
                >
                  {e(`preset${n}`)}
                </Button>
              ))}
            </div>
            {!liveSnapshot ? (
              <p className="text-muted-foreground text-xs">{e("liveMissing")}</p>
            ) : null}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            {/* Inputs */}
            <div className="space-y-4">
              <Panel>
                <PanelTitle icon={Users}>{e("inputsHeading")}</PanelTitle>
                <SliderField
                  id={id("lib")}
                  label={e("numberLibraries")}
                  value={inputs.libraries}
                  min={INPUT_RANGES.libraries[0]}
                  max={INPUT_RANGES.libraries[1]}
                  onChange={(v) => update({ libraries: v })}
                />
                <SliderField
                  id={id("spl")}
                  label={e("averageStudents")}
                  value={inputs.studentsPerLibrary}
                  min={INPUT_RANGES.studentsPerLibrary[0]}
                  max={INPUT_RANGES.studentsPerLibrary[1]}
                  onChange={(v) => update({ studentsPerLibrary: v })}
                />
                <div className="bg-background flex items-center justify-between rounded-xl px-3 py-2 text-sm">
                  <span className="text-muted-foreground">{e("totalStudents")}</span>
                  <strong className="tabular-nums">{formatNumber(totalStudents)}</strong>
                </div>
                <SliderField
                  id={id("own")}
                  label={e("owners")}
                  value={inputs.owners}
                  min={INPUT_RANGES.owners[0]}
                  max={INPUT_RANGES.owners[1]}
                  onChange={(v) => update({ owners: v })}
                />
                <SliderField
                  id={id("stf")}
                  label={e("staffPerLibrary")}
                  value={inputs.staffPerLibrary}
                  min={INPUT_RANGES.staffPerLibrary[0]}
                  max={INPUT_RANGES.staffPerLibrary[1]}
                  onChange={(v) => update({ staffPerLibrary: v })}
                />
                <SliderField
                  id={id("act")}
                  label={e("activeShare")}
                  value={inputs.activeShare}
                  min={INPUT_RANGES.activeShare[0]}
                  max={INPUT_RANGES.activeShare[1]}
                  suffix="%"
                  onChange={(v) => update({ activeShare: v })}
                />

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium">{e("activityLevel")}</p>
                    <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
                      <ActivityIcon className="size-3.5" aria-hidden="true" />
                      {e(inputs.activity)}
                    </span>
                  </div>
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="group"
                    aria-label={e("activityLevel")}
                  >
                    {ACTIVITY_LEVELS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        aria-pressed={inputs.activity === a}
                        onClick={() => update({ activity: a })}
                        className={cn(
                          "focus-visible:ring-ring rounded-xl border px-2 py-2 text-center text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none",
                          inputs.activity === a
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-background hover:bg-accent",
                        )}
                      >
                        <span className="block font-semibold">{e(a)}</span>
                        <span className="block text-[11px] opacity-80">
                          {formatNumber(ACTIVITY_REQUESTS[a])} {e("unitRequests")}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {e(`${inputs.activity}Description`)}
                  </p>
                </div>

                <SliderField
                  id={id("mon")}
                  label={e("monthsHistory")}
                  value={inputs.months}
                  min={INPUT_RANGES.months[0]}
                  max={INPUT_RANGES.months[1]}
                  onChange={(v) => update({ months: v })}
                />
                <SliderField
                  id={id("pho")}
                  label={e("photoShare")}
                  value={inputs.photoShare}
                  min={INPUT_RANGES.photoShare[0]}
                  max={INPUT_RANGES.photoShare[1]}
                  suffix="%"
                  onChange={(v) => update({ photoShare: v })}
                />
                <SliderField
                  id={id("gro")}
                  label={e("growth")}
                  value={inputs.growth}
                  min={INPUT_RANGES.growth[0]}
                  max={INPUT_RANGES.growth[1]}
                  suffix="%"
                  onChange={(v) => update({ growth: v })}
                />
              </Panel>

              <details className="group bg-muted/40 rounded-2xl">
                <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                  <Database className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{e("advancedAssumptions")}</span>
                    <span className="text-muted-foreground block text-xs">
                      {e("advancedDescription")}
                    </span>
                  </span>
                  <ChevronDown
                    className="text-muted-foreground size-4 transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </summary>
                <div className="space-y-3 px-4 pb-4">
                  {(
                    [
                      ["dbPerStudentKB", "dbPerStudent", "unitKb", null],
                      ["dbPerStudentMonthKB", "dbPerStudentMonth", "unitKb", null],
                      ["dbPerLibraryKB", "dbPerLibrary", "unitKb", null],
                      ["dbBaseMB", "dbBase", "unitMb", "dbBaseHelp"],
                      ["photoKB", "photoSize", "unitKb", "photoSizeHelp"],
                      ["responseKB", "responseSize", "unitKb", null],
                      ["photoViewsPerActiveUserPerDay", "photoViews", null, null],
                      ["seatMapViewsPerStudentPerDay", "seatMapViews", null, "seatMapViewsHelp"],
                      ["seatMapMissesPerLibraryPerDay", "seatMapMisses", null, "seatMapMissesHelp"],
                      ["seatMapKB", "seatMapSize", "unitKb", null],
                    ] as const
                  ).map(([key, label, unit, help]) => (
                    <div key={key} className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <label htmlFor={id(key)} className="text-sm">
                          {e(label)}
                        </label>
                        {help ? <p className="text-muted-foreground text-xs">{e(help)}</p> : null}
                      </div>
                      <NumberBox
                        id={id(key)}
                        label={e(label)}
                        value={inputs.assumptions[key]}
                        min={0}
                        max={key === "dbBaseMB" ? 1_000_000_000 : 1_000_000}
                        step={0.1}
                        suffix={unit ? e(unit) : undefined}
                        onChange={(v) => updateAssumption(key, v)}
                      />
                    </div>
                  ))}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => commit({ ...inputs, assumptions: base.assumptions })}
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    {e("resetAssumptions")}
                  </Button>
                </div>
              </details>
            </div>

            {/* Results */}
            <div className="space-y-4" aria-live="polite">
              {profit ? <PlanProfit {...profit} inputs={inputs} /> : null}
              <section className={cn("space-y-3 rounded-2xl p-4", SOFT[status])}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold tracking-wider uppercase opacity-80">
                    {e("summaryLabel")}
                  </p>
                  <span className="bg-background/70 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                    {e(verdict)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-xs opacity-80">{e("firstLimit")}</p>
                    <p className="font-semibold">{e(METER_LABELS[first.id])}</p>
                    <p className="text-xs tabular-nums opacity-80">
                      {formatNumber(first.percentage, 1)}% {e("percentage")}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs opacity-80">{e("maxCapacity")}</p>
                    <p className="font-semibold tabular-nums">
                      {capText} {e("libraries")}
                    </p>
                    <p className="text-xs tabular-nums opacity-80">
                      {formatNumber(capacity.students)} {e("matchingStudents")}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs opacity-80">{e("timeUntilFull")}</p>
                    <p className="font-semibold">{timeLabel(monthsFull, e)}</p>
                  </div>
                  <div
                    className="bg-background/60 col-span-2 rounded-xl p-3"
                    data-testid="assumptions-summary"
                  >
                    <p className="mb-1.5 text-xs font-semibold opacity-80">
                      {e("assumptionsTitle")}
                    </p>
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                      {getAssumptionsSummary(inputs).map((item) => (
                        <div key={item.key} className="flex justify-between gap-2">
                          <dt className="opacity-80">{e(item.key)}</dt>
                          <dd className="font-semibold tabular-nums">
                            {item.unit === "activity"
                              ? e(item.value as ActivityLevel)
                              : item.unit === "months"
                                ? e("assumptionMonths", {
                                    value: formatNumber(item.value as number),
                                  })
                                : `${formatNumber(item.value as number)}${item.unit === "%" ? "%" : item.unit === "kb" ? " KB" : ""}`}
                          </dd>
                        </div>
                      ))}
                      <div className="flex justify-between gap-2">
                        <dt className="opacity-80">{e("activeShareRange")}</dt>
                        <dd className="font-semibold tabular-nums">
                          {activeRange.low}–{activeRange.high}%
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
                {paidPlans.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-current/15 pt-3 text-xs">
                    <span>{e("planNeeded")}</span>
                    {paidPlans.map((p) => (
                      <span
                        key={p}
                        className="bg-background/70 rounded-full px-2 py-0.5 font-semibold"
                      >
                        {e(p)}
                      </span>
                    ))}
                  </div>
                ) : null}
              </section>

              {(["supabase", "cloudflare"] as const).map((group) => (
                <Panel key={group} className="bg-background border">
                  <PanelTitle icon={group === "supabase" ? Database : Cloud}>
                    {e(group === "supabase" ? "supabaseGroup" : "cloudflareGroup")}
                  </PanelTitle>
                  {estimate.meters
                    .filter((m) => m.group === group)
                    .map((m) => (
                      <MeterRow key={m.id} meter={m} />
                    ))}
                </Panel>
              ))}
            </div>
          </div>

          <ModeRangesTable rows={modeRanges} low={activeRange.low} high={activeRange.high} />

          <Panel>
            <div>
              <PanelTitle icon={Activity}>{e("comparisonHeading")}</PanelTitle>
              <p className="text-muted-foreground mt-1 text-xs">{e("comparisonDescription")}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {ACTIVITY_LEVELS.map((a) => (
                <ComparisonCard key={a} activity={a} inputs={inputs} />
              ))}
            </div>
          </Panel>

          <p className="text-muted-foreground flex items-start gap-2 text-xs">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {e("footnote")}
          </p>
        </div>

        {/* Sticky footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <Button variant="ghost" size="sm" onClick={reset} className="mr-auto">
            <RotateCcw className="size-4" aria-hidden="true" />
            {e("reset")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void onCopy()}>
            {copy === "copied" ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Copy className="size-4" aria-hidden="true" />
            )}
            {copy === "copied"
              ? e("copied")
              : copy === "failed"
                ? e("copyFailed")
                : e("copyReport")}
          </Button>
          <Button size="sm" asChild>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(report())}`}
              target="_blank"
              rel="noreferrer"
            >
              <Share2 className="size-4" aria-hidden="true" />
              {e("shareWhatsApp")}
            </a>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
