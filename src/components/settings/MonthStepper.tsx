import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { todayIST } from "@/lib/admin-data";
import { shiftYm } from "@/lib/platform-expenses";

const LOCALES: Record<string, string> = { en: "en-IN", hi: "hi-IN", hinglish: "en-IN" };

export function ymLabel(ym: string, lang: string, month: "short" | "long" = "long") {
  return new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(LOCALES[lang] ?? "en-IN", {
    month,
    year: month === "long" ? "numeric" : undefined,
    timeZone: "UTC",
  });
}

/** ‹ December 2026 › — can't go past the current month. */
export function MonthStepper({
  value,
  onChange,
}: {
  value: string;
  onChange: (ym: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const now = todayIST().slice(0, 7);
  return (
    <div className="bg-card shadow-soft flex items-center justify-between rounded-full p-1">
      <button
        type="button"
        aria-label={t("monthPick.prev")}
        onClick={() => onChange(shiftYm(value, -1))}
        className="hover:bg-muted flex size-10 items-center justify-center rounded-full"
      >
        <ChevronLeft className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
      <span className="text-sm font-semibold">{ymLabel(value, i18n.language)}</span>
      <button
        type="button"
        aria-label={t("monthPick.next")}
        disabled={value >= now}
        onClick={() => onChange(shiftYm(value, 1))}
        className="hover:bg-muted flex size-10 items-center justify-center rounded-full disabled:opacity-30"
      >
        <ChevronRight className="size-5" strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}

export function NeedsDbUpdate() {
  const { t } = useTranslation();
  return (
    <div className="bg-card shadow-soft rounded-[20px] px-6 py-8 text-center">
      <p className="font-semibold">{t("dbUpdate.title")}</p>
      <p className="text-muted-foreground mt-2 text-sm">{t("dbUpdate.help")}</p>
    </div>
  );
}
