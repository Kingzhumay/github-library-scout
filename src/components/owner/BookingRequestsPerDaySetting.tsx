import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSupabase } from "@/lib/supabase";
import { isMissingColumn } from "@/lib/db-errors";
import { STALE_MS } from "@/lib/refresh";
import { showSaveError } from "@/lib/save-guard";
import {
  BOOKING_REQUESTS_PER_DAY_DEFAULT,
  BOOKING_REQUESTS_PER_DAY_MAX,
  BOOKING_REQUESTS_PER_DAY_MIN,
  isBookingRequestsPerDay,
} from "@/lib/booking-guard";

/**
 * Step 8.6b — library setting "Booking requests per day" 1–200 (default 20; owner only,
 * locked / view-as = read only). Its own tiny read + its own one-column update (like 8.5b),
 * so the main settings form keeps working when the 8.6b SQL has not been run yet.
 */
export function BookingRequestsPerDaySetting({
  branchId,
  canEdit,
}: {
  branchId: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const key = ["booking-requests-per-day", branchId];
  const q = useQuery({
    queryKey: key,
    staleTime: STALE_MS,
    queryFn: async (): Promise<{ value: number | null; missing: boolean }> => {
      const supabase = getSupabase();
      if (!supabase) return { value: null, missing: false };
      const { data, error } = await supabase
        .from("branches")
        .select("booking_requests_per_day")
        .eq("id", branchId)
        .maybeSingle();
      if (error) {
        if (isMissingColumn(error, "booking_requests_per_day"))
          return { value: null, missing: true };
        throw error;
      }
      const v = Number(
        (data as { booking_requests_per_day?: unknown } | null)?.booking_requests_per_day,
      );
      return {
        value: isBookingRequestsPerDay(v) ? v : BOOKING_REQUESTS_PER_DAY_DEFAULT,
        missing: false,
      };
    },
  });

  useEffect(() => {
    if (q.data?.value != null) setText(String(q.data.value));
  }, [q.data?.value]);

  const n = Number(text);
  const valid = text.trim() !== "" && isBookingRequestsPerDay(n);
  const changed = valid && n !== q.data?.value;

  const save = async () => {
    const supabase = getSupabase();
    if (!supabase || !canEdit || !changed) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("branches")
        .update({ booking_requests_per_day: n })
        .eq("id", branchId);
      if (error) throw error;
      queryClient.setQueryData(key, { value: n, missing: false });
      toast(t("setup.saved"));
    } catch (err) {
      showSaveError(err, () => void save());
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-2 border-t pt-4" aria-labelledby="booking-requests-per-day">
      <h3 id="booking-requests-per-day" className="text-sm font-medium">
        {t("x86b.title")}
      </h3>
      <p className="text-muted-foreground text-xs">{t("x86b.help")}</p>
      {q.data?.missing ? (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm" role="status">
          {t("x86b.needsSql")}
        </p>
      ) : (
        <div className="flex items-center gap-2">
          <Input
            aria-labelledby="booking-requests-per-day"
            inputMode="numeric"
            className="min-h-11 w-28"
            value={text}
            min={BOOKING_REQUESTS_PER_DAY_MIN}
            max={BOOKING_REQUESTS_PER_DAY_MAX}
            disabled={!canEdit || busy || q.isLoading}
            onChange={(ev) => setText(ev.target.value.replace(/\D/g, "").slice(0, 3))}
            onKeyDown={(ev) => {
              if (ev.key === "Enter") void save();
            }}
          />
          {canEdit && (
            <Button
              type="button"
              className="min-h-11 rounded-full"
              disabled={!changed || busy}
              onClick={() => void save()}
            >
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("x86b.save")}
            </Button>
          )}
        </div>
      )}
      {!q.data?.missing && text !== "" && !valid && (
        <p className="text-destructive text-xs" role="alert">
          {t("x86b.invalid")}
        </p>
      )}
    </section>
  );
}
