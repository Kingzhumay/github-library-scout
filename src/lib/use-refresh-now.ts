import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { refreshNow } from "@/lib/refresh";

/** Step 6.5: load what is on screen again now (ignores the 5 min). Error → toast + retry. */
export function useRefreshNow() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (): Promise<void> => {
    setBusy(true);
    let ok = false;
    try {
      ok = await refreshNow(queryClient);
    } finally {
      setBusy(false);
    }
    if (!ok)
      toast.error(t("refresh.failed"), {
        action: { label: t("refresh.retry"), onClick: () => void run() },
      });
  }, [queryClient, t]);
  return { busy, run };
}
