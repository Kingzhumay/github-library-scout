import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function LanguageToggle({ className }: { className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t("common.language")}
      className={cn("bg-card shadow-soft inline-flex rounded-full p-1", className)}
    >
      {LANGUAGES.map((l) => {
        const active = i18n.language === l.code;
        return (
          <button
            key={l.code}
            type="button"
            aria-pressed={active}
            aria-label={l.label}
            onClick={() => setLanguage(l.code)}
            className={cn(
              "min-h-11 min-w-11 rounded-full px-3 text-sm transition-colors duration-200",
              active
                ? "bg-primary text-primary-foreground font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {l.short}
          </button>
        );
      })}
    </div>
  );
}
