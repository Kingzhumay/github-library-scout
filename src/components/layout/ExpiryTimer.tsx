import { Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { expiryLeft, useNowMinute } from "@/lib/expiry-timer";
import { cn } from "@/lib/utils";

/** Small clock + "12 days left" / "3 hours left" / "Expired" (IST). Amber under 7 days, red when over. */
export function ExpiryTimer({
  expiry,
  className,
  compact = false,
}: {
  expiry: string | null;
  className?: string;
  /** Header on phones: "29d" instead of "29 days left", so the library name has room. */
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const left = expiryLeft(expiry, useNowMinute());
  // No expiry at all = plan never started (new sign-up), not "Expired".
  const notStarted = !expiry;
  const label = notStarted
    ? t("expiry.notStarted")
    : left.unit === "expired"
      ? t("expiry.expired")
      : t(`expiry.${left.unit}`, { count: left.count });
  const short =
    notStarted || left.unit === "expired"
      ? label
      : t(`expiry.short_${left.unit}`, { count: left.count });
  return (
    <span
      title={t("expiry.title")}
      aria-label={`${t("expiry.title")}: ${label}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        notStarted
          ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
          : left.tone === "expired"
            ? "bg-destructive/15 text-destructive"
            : left.tone === "soon"
              ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              : "bg-primary/10 text-primary",
        className,
      )}
    >
      <Clock className="size-3.5" strokeWidth={2} aria-hidden />
      {compact ? (
        <>
          <span className="sm:hidden" aria-hidden>
            {short}
          </span>
          <span className="hidden sm:inline" aria-hidden>
            {label}
          </span>
        </>
      ) : (
        label
      )}
    </span>
  );
}
