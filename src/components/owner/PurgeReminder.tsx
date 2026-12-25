import { Link } from "@tanstack/react-router";
import { Archive, AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button } from "@/components/ui/button";
import type { PurgeReminder } from "@/lib/purge-helpers";
import { cn } from "@/lib/utils";

function reminderText(t: TFunction, r: PurgeReminder): string {
  const when = r.daysLeft === 0 ? t("purge.today") : t("purge.inDays", { count: r.daysLeft });
  return t("purge.text", { count: r.count, when });
}

/** Banner above every owner screen, 10 / 5 / 2 days before deleted students are removed. */
export function PurgeReminderBanner({
  reminder,
  onLater,
}: {
  reminder: PurgeReminder;
  onLater: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col gap-3 rounded-[20px] p-4 sm:flex-row sm:items-center",
        reminder.stage === 2
          ? "bg-destructive/10 text-destructive"
          : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <AlertTriangle className="mt-0.5 size-5 shrink-0" strokeWidth={1.75} aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{reminderText(t, reminder)}</p>
          <p className="mt-0.5 text-xs opacity-90">{t("purge.help")}</p>
        </div>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button variant="ghost" className="min-h-11 rounded-full" onClick={onLater}>
          {t("purge.later")}
        </Button>
        <Button asChild className="min-h-11 rounded-full">
          <Link to="/app/backup">
            <Archive strokeWidth={1.75} aria-hidden />
            {t("purge.backup")}
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** Same reminder as a card at the top of the bell feed. */
export function PurgeReminderCard({
  reminder,
  onOpenBackup,
}: {
  reminder: PurgeReminder;
  onOpenBackup: () => void;
}) {
  const { t } = useTranslation();
  return (
    <article className="bg-card shadow-soft rounded-[20px] p-4">
      <h3 className="flex items-center gap-2 font-semibold">
        <AlertTriangle
          className={cn(
            "size-4 shrink-0",
            reminder.stage === 2 ? "text-destructive" : "text-amber-600",
          )}
          strokeWidth={1.75}
          aria-hidden
        />
        <span className="min-w-0 flex-1">{t("purge.title")}</span>
      </h3>
      <p className="text-muted-foreground mt-1 text-sm">{reminderText(t, reminder)}</p>
      <p className="text-muted-foreground mt-1 text-sm">{t("purge.help")}</p>
      <Button asChild className="mt-3 min-h-11 rounded-full" onClick={onOpenBackup}>
        <Link to="/app/backup">
          <Archive strokeWidth={1.75} aria-hidden />
          {t("purge.backup")}
        </Link>
      </Button>
    </article>
  );
}
