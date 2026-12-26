import { CheckCircle2, ChevronDown, ShieldCheck, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

const OWNER_IN = [
  "library",
  "setup",
  "students",
  "bookings",
  "fees",
  "expenses",
  "waitlist",
  "staffPerms",
  "plan",
] as const;
const PLATFORM_IN = ["allLibraries", "plans", "offersAnn", "settings", "adminExpenses"] as const;
const OUT = ["logins", "photos", "audit", "reads"] as const;

/** "What is in this backup?" — included, not included, and how the rest stays safe. */
export function BackupScopeInfo({ platform }: { platform: boolean }) {
  const { t } = useTranslation();
  const included = platform ? [...PLATFORM_IN, ...OWNER_IN] : OWNER_IN;
  return (
    <details className="bg-card shadow-soft group rounded-[20px] p-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 font-semibold">
        <ShieldCheck className="text-primary size-5 shrink-0" aria-hidden />
        <span className="flex-1">{t("backupInfo.title")}</span>
        <ChevronDown
          className="text-muted-foreground size-4 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="mt-3 space-y-4 text-sm">
        <div>
          <p className="mb-2 font-semibold text-emerald-700 dark:text-emerald-400">
            {t("backupInfo.included")}
          </p>
          <ul className="space-y-1.5">
            {included.map((k) => (
              <li key={k} className="flex gap-2">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                <span>{t(`backupInfo.in.${k}`)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-destructive mb-2 font-semibold">{t("backupInfo.excluded")}</p>
          <ul className="space-y-3">
            {OUT.map((k) => (
              <li key={k} className="flex gap-2">
                <XCircle className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  <span className="font-medium">{t(`backupInfo.out.${k}.what`)}</span>
                  <span className="text-muted-foreground block text-[13px]">
                    {t("backupInfo.safe")}: {t(`backupInfo.out.${k}.safe`)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="bg-muted rounded-xl p-3 text-[13px]">{t("backupInfo.note")}</p>
      </div>
    </details>
  );
}
