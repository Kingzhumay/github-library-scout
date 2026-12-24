import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

export function PlaceholderPage({ titleKey, icon: Icon }: { titleKey: string; icon: LucideIcon }) {
  const { t } = useTranslation();
  return (
    <section>
      <h1 className="text-2xl font-bold tracking-tight">{t(titleKey)}</h1>
      <div className="bg-card shadow-soft mt-4 flex flex-col items-center rounded-lg px-6 py-14 text-center">
        <span className="bg-muted flex size-14 items-center justify-center rounded-full">
          <Icon className="size-6" strokeWidth={1.75} aria-hidden />
        </span>
        <p className="text-muted-foreground mt-4 max-w-xs text-sm">{t("common.placeholder")}</p>
      </div>
    </section>
  );
}
