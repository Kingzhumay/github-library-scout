import { CloudOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatLastUpdated, useIsOffline, useLastUpdated } from "@/lib/offline-status";

/**
 * Step 6.6a: thin strip under the header while there is no internet:
 * "Offline, last updated 4:05 PM". Disappears by itself when the net is back.
 */
export function OfflineBar() {
  const { t, i18n } = useTranslation();
  const offline = useIsOffline();
  const at = useLastUpdated(offline);
  if (!offline) return null;
  const time = formatLastUpdated(at, Date.now(), i18n.language);
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-9 items-center justify-center gap-2 bg-amber-500/95 px-4 py-1.5 text-center text-sm font-semibold text-amber-950"
    >
      <CloudOff className="size-4 shrink-0" strokeWidth={2} aria-hidden />
      <span>{time ? t("offlineBar.label", { time }) : t("offlineBar.noTime")}</span>
    </div>
  );
}
