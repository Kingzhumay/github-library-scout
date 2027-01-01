import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { getSupabase } from "@/lib/supabase";
import { isMissingColumn } from "@/lib/db-errors";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";

/**
 * Step 8.5b — library setting "PIN at every check-in" (default on; owner only, locked /
 * view-as = read only). Its own tiny read + its own one-column update (like 8.4c
 * StudentsPerPhoneSetting), so the main settings form keeps working when the 8.5b SQL
 * has not been run yet (then a "Database update needed" note shows).
 */
export function PinEveryCheckinSetting({
  branchId,
  canEdit,
}: {
  branchId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const key = ["pin-every-checkin", branchId];
  const q = useQuery({
    queryKey: key,
    staleTime: STALE_MS,
    queryFn: async (): Promise<{ value: boolean | null; missing: boolean }> => {
      const supabase = getSupabase();
      if (!supabase) return { value: null, missing: false };
      const { data, error } = await supabase
        .from("branches")
        .select("pin_every_checkin")
        .eq("id", branchId)
        .maybeSingle();
      if (error) {
        if (isMissingColumn(error, "pin_every_checkin")) return { value: null, missing: true };
        throw error;
      }
      const v = (data as { pin_every_checkin?: unknown } | null)?.pin_every_checkin;
      return { value: v !== false, missing: false };
    },
  });

  const save = async (on: boolean) => {
    const supabase = getSupabase();
    if (!supabase || !canEdit || on === q.data?.value) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("branches")
        .update({ pin_every_checkin: on })
        .eq("id", branchId);
      if (error) throw error;
      queryClient.setQueryData(key, { value: on, missing: false });
      toast(t("setup.saved"));
    } catch (err) {
      showSaveError(err, () => void save(on));
    } finally {
      setBusy(false);
    }
  };

  const on = q.data?.value ?? true;
  return (
    <section className="grid gap-2 border-t pt-4" aria-labelledby="pin-every-checkin">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h3 id="pin-every-checkin" className="text-sm font-medium">
          {t("x85b.title")}
        </h3>
        {!q.data?.missing && (
          <div className="flex items-center gap-2">
            {busy && <Loader2 className="size-4 animate-spin" strokeWidth={1.75} aria-hidden />}
            <span className="text-muted-foreground text-xs" aria-hidden>
              {on ? t("x85b.on") : t("x85b.off")}
            </span>
            <Switch
              aria-labelledby="pin-every-checkin"
              checked={on}
              disabled={!canEdit || busy || q.isLoading}
              onCheckedChange={(v) => void save(v)}
            />
          </div>
        )}
      </div>
      <p className="text-muted-foreground text-xs">{t("x85b.help")}</p>
      {q.data?.missing && (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm" role="status">
          {t("x85b.needsSql")}
        </p>
      )}
    </section>
  );
}
