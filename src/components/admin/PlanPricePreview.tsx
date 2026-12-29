import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { planPricePreview } from "@/lib/plan-compare";

const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

/** Step 3.2: old vs new price + earnings for X libraries, while editing. Browser maths only. */
export function PricePreview({
  oldPrice,
  newPrice,
  libraries,
  onLibrariesChange,
}: {
  oldPrice: number | null;
  newPrice: string;
  libraries: string;
  onLibrariesChange: (v: string) => void;
}) {
  const { t } = useTranslation();
  const p = planPricePreview(oldPrice, newPrice, libraries);
  const change = p.monthlyChange;
  return (
    <section className="bg-muted/50 grid gap-3 rounded-xl p-3" data-testid="plan-price-preview">
      <p className="text-sm font-semibold">{t("planPreview.title")}</p>
      <div className="grid gap-2">
        <label htmlFor="plan-preview-libraries" className="text-xs font-medium">
          {t("planPreview.libraries")}
        </label>
        <Input
          id="plan-preview-libraries"
          type="number"
          inputMode="numeric"
          min={0}
          step="1"
          value={libraries}
          onChange={(e) => onLibrariesChange(e.target.value)}
          className="min-h-11 rounded-xl"
        />
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {p.oldPrice != null && (
          <div>
            <dt className="text-muted-foreground text-xs">{t("planPreview.oldPrice")}</dt>
            <dd className="font-semibold">{inr(p.oldPrice)}</dd>
          </div>
        )}
        <div>
          <dt className="text-muted-foreground text-xs">{t("planPreview.newPrice")}</dt>
          <dd className="font-semibold">{inr(p.newPrice)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">{t("planPreview.perMonth")}</dt>
          <dd className="font-semibold" data-testid="plan-preview-monthly">
            {inr(p.newMonthly)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">{t("planPreview.perYear")}</dt>
          <dd className="font-semibold" data-testid="plan-preview-yearly">
            {inr(p.newYearly)}
          </dd>
        </div>
      </dl>
      {change != null && change !== 0 && (
        <p
          className={
            change > 0
              ? "text-xs text-emerald-700 dark:text-emerald-400"
              : "text-destructive text-xs"
          }
          data-testid="plan-preview-change"
        >
          {t(change > 0 ? "planPreview.more" : "planPreview.less", {
            amount: inr(Math.abs(change)),
          })}
        </p>
      )}
    </section>
  );
}
