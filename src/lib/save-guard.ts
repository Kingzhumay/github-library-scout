import { toast } from "sonner";
import i18n from "@/lib/i18n";

/**
 * Step 6.6b — buttons never freeze. Every save handler keeps its busy state inside
 * `try { … } finally { setBusy(false) }`; anything that still throws (no internet, server
 * down, a bug) lands here: ONE shared red toast with a clear reason + "Try again".
 * Errors a screen already shows itself (inline red text) are not repeated here.
 */

/** One toast id: a second failure replaces the first instead of stacking. */
export const SAVE_ERROR_TOAST_ID = "lp-save-error";

/** Browser / fetch said the internet is not there (wording differs per browser). */
export function isNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = String(
    (err as { message?: unknown } | null)?.message ?? (typeof err === "string" ? err : ""),
  ).toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed") ||
    msg.includes("load failed") ||
    msg.includes("fetch failed") ||
    msg.includes("network error") ||
    msg.includes("timed out") ||
    msg.includes("timeout")
  );
}

/** "offline" = internet problem, "failed" = anything else. */
export function saveErrorKind(err: unknown): "offline" | "failed" {
  return isNetworkError(err) ? "offline" : "failed";
}

/** Show the shared save error. `retry` = run the same save again (same form values). */
export function showSaveError(err: unknown, retry?: () => void): void {
  if (typeof console !== "undefined") console.error("[save failed]", err);
  const kind = saveErrorKind(err);
  toast.error(i18n.t(`saveErr.${kind}`), {
    id: SAVE_ERROR_TOAST_ID,
    description: i18n.t("saveErr.safe"),
    ...(retry
      ? {
          action: {
            label: i18n.t("saveErr.retry"),
            onClick: () => {
              toast.dismiss(SAVE_ERROR_TOAST_ID);
              retry();
            },
          },
        }
      : {}),
  });
}
