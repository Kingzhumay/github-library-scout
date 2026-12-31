import { useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { pushAnnouncementToOwners } from "@/lib/platform-announcement.functions";
import { getSupabase } from "@/lib/supabase";

/** Max hisse ek publish par (20 × 120 = 2,400 phones; 75 libraries ke liye 1–2 kaafi). */
export const SA_PUSH_MAX_PARTS = 20;

export type OwnerPushErrorKey = "notSetUp" | "tooMany" | "expired" | "failed";

export function ownerPushErrorKey(message: string): OwnerPushErrorKey {
  if (message.includes("LP_PUSH_NOT_SET_UP") || message.includes("LP_NOT_CONFIGURED"))
    return "notSetUp";
  if (message.includes("LP_RATE_LIMITED")) return "tooMany";
  if (message.includes("LP_ANN_EXPIRED")) return "expired";
  return "failed";
}

/**
 * Super Admin: suchna publish hone ke baad owners ko push (background, save ko kabhi nahi
 * rokta). Hisse ek-ek karke, jab tak `more`. Result ek chhota toast.
 */
export function usePushToOwners() {
  const { t } = useTranslation();
  const fn = useServerFn(pushAnnouncementToOwners);
  return useCallback(
    async (id: string) => {
      try {
        const session = (await getSupabase()?.auth.getSession())?.data.session;
        if (!session) return;
        let after: string | null = null;
        let sent = 0;
        let failed = 0;
        let total = 0;
        for (let i = 0; i < SA_PUSH_MAX_PARTS; i++) {
          const r = await fn({ data: { accessToken: session.access_token, id, after } });
          sent += r.sent;
          failed += r.failed;
          total = r.total;
          if (!r.more || !r.after) break;
          after = r.after;
        }
        if (total === 0) toast(t("sa74f.none"));
        else toast.success(t("sa74f.sent", { sent, total, failed }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err ?? "");
        toast.error(t(`sa74f.err.${ownerPushErrorKey(msg)}`));
      }
    },
    [fn, t],
  );
}
