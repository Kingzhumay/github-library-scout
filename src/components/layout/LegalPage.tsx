import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { POLICY_UPDATED } from "@/lib/app-info";
import { LanguageToggle } from "./LanguageToggle";
import { Logo } from "./Logo";
import { SiteFooter } from "./SiteFooter";

const SECTIONS = {
  privacy: ["s1", "s2", "s3", "s4", "s5", "s6"],
  terms: ["s1", "s2", "s3", "s4", "s5", "s6", "s7"],
} as const;

/** Public Privacy / Terms page. Text lives in the locale files under legal.<kind>. */
export function LegalPage({ kind }: { kind: "privacy" | "terms" }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const back = () => {
    if (window.history.length > 1) window.history.back();
    else void navigate({ to: "/login" });
  };
  return (
    <div className="bg-background flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-2xl items-center justify-between">
        <Logo />
        <LanguageToggle />
      </div>
      <main className="mx-auto w-full max-w-2xl flex-1 py-6">
        <button
          type="button"
          onClick={back}
          className="text-muted-foreground hover:text-foreground -ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm font-medium"
        >
          <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden />
          {t("legal.back")}
        </button>
        <article className="bg-card shadow-soft mt-2 rounded-lg p-6">
          <h1 className="text-2xl font-bold tracking-tight">{t(`legal.${kind}.title`)}</h1>
          <p className="text-muted-foreground mt-1 text-xs">
            {t("legal.updated", { date: POLICY_UPDATED })}
          </p>
          <p className="mt-4 text-sm leading-relaxed">{t(`legal.${kind}.intro`)}</p>
          <ol className="mt-6 grid gap-5">
            {SECTIONS[kind].map((s, i) => (
              <li key={s}>
                <h2 className="text-base font-semibold">
                  {i + 1}. {t(`legal.${kind}.${s}.title`)}
                </h2>
                <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                  {t(`legal.${kind}.${s}.text`)}
                </p>
              </li>
            ))}
          </ol>
        </article>
      </main>
      <SiteFooter className="mt-4" />
    </div>
  );
}
