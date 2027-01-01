import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { isMissingColumn } from "@/lib/db-errors";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";
import { cn } from "@/lib/utils";
import { STUDENTS_PER_PHONE, isStudentsPerPhone } from "@/lib/student-phones";

/**
 * Step 8.4c — library setting "Students per phone" 1–3 (owner only; staff see it read only).
 * Its own tiny read + its own one-column update, so the main settings form keeps working
 * when the 8.4a SQL has not been run yet (then a "Database update needed" note shows).
 * Lowering it never unbinds phones already bound; it applies to the next phone binding.
 */
export function StudentsPerPhoneSetting({
  branchId,
  canEdit,
}: {
  branchId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<number | null>(null);
  const key = ["students-per-phone", branchId];
  const q = useQuery({
    queryKey: key,
    staleTime: STALE_MS,
    queryFn: async (): Promise<{ value: number | null; missing: boolean }> => {
      const supabase = getSupabase();
      if (!supabase) return { value: null, missing: false };
      const { data, error } = await supabase
        .from("branches")
        .select("students_per_phone")
        .eq("id", branchId)
        .maybeSingle();
      if (error) {
        if (isMissingColumn(error, "students_per_phone")) return { value: null, missing: true };
        throw error;
      }
      const v = Number((data as { students_per_phone?: unknown } | null)?.students_per_phone);
      return { value: isStudentsPerPhone(v) ? v : 2, missing: false };
    },
  });

  const save = async (n: 1 | 2 | 3) => {
    const supabase = getSupabase();
    if (!supabase || !canEdit || n === q.data?.value) return;
    setBusy(n);
    try {
      const { error } = await supabase
        .from("branches")
        .update({ students_per_phone: n })
        .eq("id", branchId);
      if (error) throw error;
      queryClient.setQueryData(key, { value: n, missing: false });
      toast(t("setup.saved"));
    } catch (err) {
      showSaveError(err, () => void save(n));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="grid gap-2 border-t pt-4" aria-labelledby="students-per-phone">
      <h3 id="students-per-phone" className="text-sm font-medium">
        {t("x84c.perPhone")}
      </h3>
      <p className="text-muted-foreground text-xs">{t("x84c.perPhoneHelp")}</p>
      {q.data?.missing ? (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm" role="status">
          {t("x84c.needsSql")}
        </p>
      ) : (
        <div
          className="grid grid-cols-3 gap-2"
          role="radiogroup"
          aria-labelledby="students-per-phone"
        >
          {STUDENTS_PER_PHONE.map((n) => {
            const on = q.data?.value === n;
            return (
              <Button
                key={n}
                type="button"
                role="radio"
                aria-checked={on}
                variant={on ? "default" : "outline"}
                className={cn("min-h-11 rounded-full")}
                disabled={!canEdit || busy !== null || q.isLoading}
                onClick={() => void save(n)}
              >
                {busy === n && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
                {n}
              </Button>
            );
          })}
        </div>
      )}
    </section>
  );
}
