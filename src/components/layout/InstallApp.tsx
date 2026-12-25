import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { useInstallApp, type InstallPlatform } from "@/lib/install-app";
import { cn } from "@/lib/utils";

/** Steps shown when the browser has no install prompt (iPhone, or prompt not ready). */
export function InstallStepsDialog({
  open,
  onClose,
  platform,
}: {
  open: boolean;
  onClose: () => void;
  platform: InstallPlatform;
}) {
  const { t } = useTranslation();
  const steps = t(`install.steps.${platform}`, { returnObjects: true }) as string[];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("install.title")}</DialogTitle>
          <DialogDescription>{t("install.intro")}</DialogDescription>
        </DialogHeader>
        <ol className="grid gap-2">
          {steps.map((s, i) => (
            <li key={i} className="bg-muted flex items-start gap-3 rounded-xl p-3 text-sm">
              <span className="bg-primary text-primary-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                {i + 1}
              </span>
              <span className="leading-snug">{s}</span>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Hook for any "Download app" button: opens the browser's install prompt
 * when it is ready, otherwise the steps dialog. Hidden once installed.
 */
export function useInstallAction() {
  const { t } = useTranslation();
  const app = useInstallApp();
  const [stepsOpen, setStepsOpen] = useState(false);
  const run = async () => {
    if (app.canPrompt) {
      const ok = await app.prompt();
      if (ok) toast.success(t("install.done"));
      return;
    }
    setStepsOpen(true);
  };
  const dialog = (
    <InstallStepsDialog
      open={stepsOpen}
      onClose={() => setStepsOpen(false)}
      platform={app.platform}
    />
  );
  return { visible: !app.installed, run, dialog };
}

/** Full-width button, used on the login page. */
export function InstallAppButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { visible, run, dialog } = useInstallAction();
  if (!visible) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => void run()}
        className={cn(
          "bg-muted hover:bg-accent flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-medium transition-colors",
          className,
        )}
      >
        <Download className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
        {t("install.button")}
      </button>
      {dialog}
    </>
  );
}
