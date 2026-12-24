import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { QuickAction } from "@/lib/nav";
import { cn } from "@/lib/utils";

// A light bottom sheet of our own: the pill floats above it, so its centre
// button stays tappable (and readable to screen readers) to close the sheet.
export function QuickActionsSheet({
  open,
  onOpenChange,
  actions,
  onAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actions: readonly QuickAction[];
  onAction?: (key: string) => boolean;
}) {
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  return (
    <>
      <div
        aria-hidden
        onClick={() => onOpenChange(false)}
        className={cn(
          "bg-foreground/30 fixed inset-0 z-40 transition-opacity duration-200",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <div
        role="dialog"
        aria-label={t("actions.title")}
        inert={!open}
        className={cn(
          "bg-card fixed inset-x-0 bottom-0 z-50 mx-auto max-w-lg rounded-t-[28px] px-4 pt-3 transition-transform duration-300 ease-out",
          open ? "shadow-pill translate-y-0" : "translate-y-full",
        )}
      >
        <div className="bg-muted mx-auto h-1.5 w-12 rounded-full" aria-hidden />
        <h2 className="px-1 pt-4 pb-3 text-lg font-bold">{t("actions.title")}</h2>
        <ul className="grid gap-2 pb-[calc(7.5rem+env(safe-area-inset-bottom))]">
          {actions.map((a) => (
            <li key={a.labelKey}>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  if (onAction?.(a.labelKey)) return;
                  toast(t(a.labelKey), { description: t("common.comingSoon") });
                }}
                className="bg-muted hover:bg-accent flex min-h-14 w-full items-center gap-3 rounded-lg px-4 text-left text-[15px] font-medium transition-colors"
              >
                <span className="bg-card flex size-10 shrink-0 items-center justify-center rounded-full">
                  <a.icon className="size-5" strokeWidth={1.75} aria-hidden />
                </span>
                {t(a.labelKey)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
