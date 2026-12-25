import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { expiryLeft, useNowMinute } from "@/lib/expiry-timer";
import { cn } from "@/lib/utils";

/**
 * Time left on a student's seat (booking end date, valid till the end of that day IST):
 * days, then hours on the last day, then minutes. Amber within the branch's reminder days,
 * red when over. Shares the one 1-minute ticker with the plan timer (no network).
 */
export function StudentTimer({
  end,
  soonDays,
  variant = "chip",
  className,
}: {
  end: string | null;
  soonDays: number;
  variant?: "chip" | "tile";
  className?: string;
}) {
  const { t } = useTranslation();
  const left = expiryLeft(end, useNowMinute(), soonDays);
  const short =
    left.unit === "expired" ? t("timer.over") : t(`timer.${left.unit}`, { count: left.count });
  const long =
    left.unit === "expired" ? t("expiry.expired") : t(`expiry.${left.unit}`, { count: left.count });

  if (variant === "tile") {
    return (
      <span
        aria-label={long}
        className={cn(
          "rounded-full px-1 text-[10px] leading-tight font-semibold whitespace-nowrap tabular-nums",
          left.tone === "expired"
            ? "bg-destructive text-white"
            : left.tone === "soon"
              ? "bg-amber-300 text-black"
              : "opacity-85",
          className,
        )}
      >
        {short}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        left.tone === "expired"
          ? "bg-destructive/15 text-destructive"
          : left.tone === "soon"
            ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
            : "bg-primary/10 text-primary",
        className,
      )}
    >
      <Clock className="size-3" strokeWidth={2} aria-hidden />
      {long}
    </span>
  );
}
