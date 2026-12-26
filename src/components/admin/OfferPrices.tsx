import { useTranslation } from "react-i18next";
import { formatINR } from "@/lib/booking-helpers";
import { finalAmount, offerDiscount } from "@/lib/subscription-pricing";
import { cn } from "@/lib/utils";

export type PricedPlan = { id: string; name: string; price: number | string };

/**
 * "Monthly ₹499 → ₹399 (save ₹100)" for every plan an offer covers, so the
 * Super Admin sees what owners will pay and owners see the deal clearly.
 */
export function OfferPrices({
  kind,
  value,
  plans,
  planIds,
  className,
}: {
  kind: "percent" | "flat";
  value: number;
  plans: PricedPlan[];
  /** Empty = every plan. */
  planIds: string[];
  className?: string;
}) {
  const { t } = useTranslation();
  const list = plans.filter((p) => planIds.length === 0 || planIds.includes(p.id));
  if (!(value > 0) || list.length === 0) return null;
  return (
    <ul className={cn("grid gap-1.5", className)} aria-label={t("x26.offerPrice.title")}>
      {list.map((p) => {
        const price = Number(p.price) || 0;
        const off = offerDiscount({ kind, value }, price);
        const final = finalAmount(price, off);
        return (
          <li
            key={p.id}
            className="bg-muted flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-xl px-3 py-2 text-sm"
          >
            <span className="min-w-0 font-medium break-words">{p.name}</span>
            <span className="flex flex-wrap items-baseline gap-x-2 tabular-nums">
              {off > 0 && <s className="text-muted-foreground text-xs">{formatINR(price)}</s>}
              <span className="text-base font-bold">{formatINR(final)}</span>
              {off > 0 && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {t("x26.offerPrice.save", { amount: formatINR(off) })}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
