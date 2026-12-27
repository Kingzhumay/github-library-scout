import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { LibraryStatus } from "@/lib/admin-data";

const styles: Record<LibraryStatus, string> = {
  active: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  new: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  expired: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  suspended: "bg-destructive/15 text-destructive",
};

export function StatusBadge({ status }: { status: LibraryStatus }) {
  const { t } = useTranslation();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        styles[status],
      )}
    >
      {t(`libraries.status.${status}`)}
    </span>
  );
}
