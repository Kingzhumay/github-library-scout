import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { LibraryRow } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
import { isMissingColumn } from "@/lib/db-errors";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";
import {
  SUSPEND_SERVICES,
  normalizeKeepOn,
  sameServices,
  type SuspendService,
} from "@/lib/suspend-services";

const dialogClass =
  "bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill";

type KeepOn = { value: SuspendService[]; missing: boolean };

const suspendServicesKey = (orgId: string) => ["suspend-keep-on", orgId];

/**
 * Step 8.8a — Super Admin → suspended library → "Services": tick which services stay ON
 * during suspend (the rest stay off). Its own small read + one-column update, so the
 * libraries list keeps working before the 8.8a SQL is run ("Database update needed").
 */
export function SuspendServicesDialog({
  library,
  onOpenChange,
  onSaved,
}: {
  library: LibraryRow | null;
  onOpenChange: (open: boolean) => void;
  onSaved?: (orgId: string, keepOn: SuspendService[]) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const orgId = library?.id ?? "";
  const [picked, setPicked] = useState<SuspendService[]>([]);
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: suspendServicesKey(orgId),
    enabled: !!library,
    staleTime: STALE_MS,
    queryFn: async (): Promise<KeepOn> => {
      const supabase = getSupabase();
      if (!supabase) return { value: [], missing: false };
      const { data, error } = await supabase
        .from("organizations")
        .select("suspend_keep_on")
        .eq("id", orgId)
        .maybeSingle();
      if (error) {
        if (isMissingColumn(error, "suspend_keep_on")) return { value: [], missing: true };
        throw error;
      }
      return {
        value: normalizeKeepOn((data as { suspend_keep_on?: unknown } | null)?.suspend_keep_on),
        missing: false,
      };
    },
  });

  useEffect(() => {
    if (library && q.data) setPicked(q.data.value);
  }, [library, q.data]);

  const toggle = (s: SuspendService, on: boolean) =>
    setPicked((p) => SUSPEND_SERVICES.filter((x) => (x === s ? on : p.includes(x))));

  const save = async () => {
    const supabase = getSupabase();
    if (!supabase || !library) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("organizations")
        .update({ suspend_keep_on: picked })
        .eq("id", library.id);
      if (error) throw error;
      queryClient.setQueryData<KeepOn>(suspendServicesKey(library.id), {
        value: picked,
        missing: false,
      });
      // Best effort: the change itself already succeeded.
      const { data } = await supabase.auth.getUser();
      await Promise.resolve(
        supabase.from("audit_log").insert({
          org_id: library.id,
          user_id: data.user?.id ?? null,
          action: "library_suspend_services",
          entity: "organization",
          entity_id: library.id,
        }),
      ).catch(() => {});
      onSaved?.(library.id, picked);
      toast(t("x88.saved"));
      onOpenChange(false);
    } catch (err) {
      showSaveError(err, () => void save());
    } finally {
      setBusy(false);
    }
  };

  const unchanged = !!q.data && sameServices(picked, q.data.value);

  return (
    <Dialog open={!!library} onOpenChange={onOpenChange}>
      <DialogContent className={dialogClass}>
        <DialogHeader>
          <DialogTitle>{t("x88.title", { name: library?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("x88.help")}</DialogDescription>
        </DialogHeader>
        {q.isLoading ? (
          <div className="flex justify-center py-6" role="status" aria-label={t("x88.loading")}>
            <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
          </div>
        ) : q.data?.missing ? (
          <p className="bg-muted rounded-xl px-4 py-3 text-sm" role="status">
            {t("x88.needsSql")}
          </p>
        ) : q.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t("libraries.saveFailed")}
          </p>
        ) : (
          <ul className="grid gap-2" aria-label={t("x88.listLabel")}>
            {SUSPEND_SERVICES.map((s) => {
              const id = `keep-on-${s}`;
              const on = picked.includes(s);
              return (
                <li key={s}>
                  <label
                    htmlFor={id}
                    className="bg-muted/50 flex min-h-11 cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5"
                  >
                    <Checkbox
                      id={id}
                      checked={on}
                      disabled={busy}
                      onCheckedChange={(v) => toggle(s, v === true)}
                      className="mt-0.5"
                    />
                    <span className="grid gap-0.5">
                      <span className="text-sm font-medium">
                        {t(`x88.service.${s}`)}{" "}
                        <span className={on ? "text-primary" : "text-muted-foreground"}>
                          · {t(on ? "x88.on" : "x88.off")}
                        </span>
                      </span>
                      <span className="text-muted-foreground text-xs">{t(`x88.about.${s}`)}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-muted-foreground text-xs">{t("x88.note")}</p>
        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            onClick={() => onOpenChange(false)}
          >
            {t("x88.cancel")}
          </Button>
          <Button
            className="min-h-11 rounded-full"
            disabled={busy || unchanged || !q.data || q.data.missing}
            onClick={() => void save()}
          >
            {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
            {t("x88.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
