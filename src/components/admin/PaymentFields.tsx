import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PLAN_HISTORY_TYPES, type PaymentDraft } from "@/lib/income-helpers";

/** Plan type, payment mode and amount — saved to Income (plan_history) automatically. */
export function PaymentFields({
  value,
  onChange,
  idPrefix,
}: {
  value: PaymentDraft;
  onChange: (next: PaymentDraft) => void;
  idPrefix: string;
}) {
  const { t } = useTranslation();
  const chip = (on: boolean) =>
    cn(
      "min-h-11 rounded-full border-2 px-4 text-sm font-medium transition-colors",
      on ? "border-primary bg-primary/5 text-foreground" : "border-border text-muted-foreground",
    );
  const free = value.type === "free_trial";
  return (
    <section className="grid gap-3" aria-labelledby={`${idPrefix}-pay-title`}>
      <div>
        <h3 id={`${idPrefix}-pay-title`} className="text-sm font-semibold">
          {t("syncPay.title")}
        </h3>
        <p className="text-muted-foreground text-xs">{t("syncPay.hint")}</p>
      </div>
      <div role="radiogroup" aria-label={t("income.col.type")} className="flex flex-wrap gap-2">
        {PLAN_HISTORY_TYPES.map((ty) => (
          <button
            key={ty}
            type="button"
            role="radio"
            aria-checked={value.type === ty}
            className={chip(value.type === ty)}
            onClick={() => onChange({ ...value, type: ty })}
          >
            {t(`income.type.${ty}`)}
          </button>
        ))}
      </div>
      {!free && (
        <div className="grid grid-cols-2 gap-2">
          <div role="radiogroup" aria-label={t("income.col.mode")} className="flex gap-2">
            {(["upi", "cash"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={value.mode === m}
                className={chip(value.mode === m)}
                onClick={() => onChange({ ...value, mode: m })}
              >
                {t(`income.mode.${m}`)}
              </button>
            ))}
          </div>
          <Input
            id={`${idPrefix}-amount`}
            type="number"
            inputMode="decimal"
            min={1}
            aria-label={t("income.col.amount")}
            placeholder={`₹ ${t("income.col.amount")}`}
            value={value.amount}
            onChange={(e) => onChange({ ...value, amount: e.target.value })}
            className="min-h-11 rounded-xl"
          />
        </div>
      )}
    </section>
  );
}
