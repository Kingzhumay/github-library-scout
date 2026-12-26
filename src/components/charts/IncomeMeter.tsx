import { Gauge } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { formatINR } from "@/lib/booking-helpers";
import { incomeMeter, meterMax } from "@/lib/meter-helpers";

/** Half-circle gauge, 0–100. */
function Dial({ pct }: { pct: number }) {
  const r = 80;
  const len = Math.PI * r;
  const angle = Math.PI * (1 - pct / 100);
  const nx = 100 + r * Math.cos(angle);
  const ny = 100 - r * Math.sin(angle);
  return (
    <svg viewBox="0 0 200 116" className="mx-auto w-full max-w-[260px]" aria-hidden>
      <defs>
        <linearGradient id="lp-meter-grad" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="#f59e0b" />
          <stop offset="55%" stopColor="var(--primary)" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      <path
        d="M20 100 A80 80 0 0 1 180 100"
        fill="none"
        stroke="var(--muted)"
        strokeWidth="16"
        strokeLinecap="round"
      />
      <path
        d="M20 100 A80 80 0 0 1 180 100"
        fill="none"
        stroke="url(#lp-meter-grad)"
        strokeWidth="16"
        strokeLinecap="round"
        strokeDasharray={len}
        strokeDashoffset={len * (1 - pct / 100)}
        style={{ transition: "stroke-dashoffset 400ms ease" }}
      />
      {pct > 0 && (
        <circle
          cx={nx}
          cy={ny}
          r="9"
          fill="var(--card)"
          stroke="var(--foreground)"
          strokeWidth="3"
          style={{ transition: "all 400ms ease" }}
        />
      )}
    </svg>
  );
}

/**
 * "Itne students pe itna monthly" meter. Slide the count, change the fee,
 * and see monthly / yearly income and how full you are.
 */
export function IncomeMeter({
  title,
  help,
  countLabel,
  feeLabel,
  initialCount,
  initialFee,
  capacity,
}: {
  title: string;
  help: string;
  countLabel: string;
  feeLabel: string;
  initialCount: number;
  initialFee: number;
  capacity: number;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [count, setCount] = useState(initialCount);
  const [fee, setFee] = useState(String(initialFee || ""));
  // Follow fresh data until the user moves something.
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (touched) return;
    setCount(initialCount);
    setFee(String(initialFee || ""));
  }, [initialCount, initialFee, touched]);

  const max = meterMax(capacity, Math.max(count, initialCount));
  const m = incomeMeter(count, Number(fee), Math.max(capacity, 1));

  return (
    <section className="bg-card shadow-soft rounded-[20px] p-4" aria-labelledby={`${id}-t`}>
      <h2
        id={`${id}-t`}
        className="text-muted-foreground flex items-center gap-2 text-xs font-medium"
      >
        <Gauge className="size-4" strokeWidth={1.75} aria-hidden />
        {title}
      </h2>
      <p className="text-muted-foreground mt-1 text-xs">{help}</p>
      <div className="relative mt-3">
        <Dial pct={m.pct} />
        <div className="absolute inset-x-0 bottom-0 text-center">
          <p className="text-3xl font-bold tracking-tight tabular-nums" aria-live="polite">
            {formatINR(m.monthly)}
          </p>
          <p className="text-muted-foreground text-xs">{t("x26.meter.perMonth")}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
        <div className="bg-muted rounded-xl p-2">
          <p className="text-muted-foreground">{t("x26.meter.yearly")}</p>
          <p className="text-sm font-bold tabular-nums">{formatINR(m.yearly)}</p>
        </div>
        <div className="bg-muted rounded-xl p-2">
          <p className="text-muted-foreground">{t("x26.meter.filled")}</p>
          <p className="text-sm font-bold tabular-nums">{m.pct}%</p>
        </div>
        <div className="bg-muted rounded-xl p-2">
          <p className="text-muted-foreground">{t("x26.meter.full")}</p>
          <p className="text-sm font-bold tabular-nums">{formatINR(m.full)}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-4">
        <div className="grid gap-2">
          <div className="flex items-center justify-between text-sm">
            <label htmlFor={`${id}-c`} className="font-medium">
              {countLabel}
            </label>
            <span className="font-bold tabular-nums">
              {count} / {max}
            </span>
          </div>
          <Slider
            id={`${id}-c`}
            min={0}
            max={max}
            step={1}
            value={[Math.min(count, max)]}
            onValueChange={([v]) => {
              setTouched(true);
              setCount(v ?? 0);
            }}
            aria-label={countLabel}
          />
        </div>
        <div className="grid gap-2">
          <label htmlFor={`${id}-f`} className="text-sm font-medium">
            {feeLabel}
          </label>
          <Input
            id={`${id}-f`}
            type="number"
            inputMode="numeric"
            min={0}
            value={fee}
            onChange={(e) => {
              setTouched(true);
              setFee(e.target.value);
            }}
            className="min-h-11 rounded-xl"
          />
        </div>
        {touched && (
          <button
            type="button"
            className="text-primary min-h-10 justify-self-start text-sm font-semibold"
            onClick={() => setTouched(false)}
          >
            {t("x26.meter.reset")}
          </button>
        )}
      </div>
    </section>
  );
}
