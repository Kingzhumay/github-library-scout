import { useQuery } from "@tanstack/react-query";
import { CalendarClock, MessageCircle } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import {
  expectedRenewals,
  monthRange,
  renewalMessage,
  waTo,
  type RenewalOrg,
} from "@/lib/library-insights";
import { getSupabase } from "@/lib/supabase";
import { STALE_MS } from "@/lib/refresh";

const COLS = "id, name, owner_name, phone, plan_expiry, plan:plans(name, price)";

/** Libraries whose plan ends this month + what each paid last time. Runs only when opened. */
function useExpected(month: { start: string; end: string }, enabled: boolean) {
  return useQuery({
    queryKey: ["libraries", "expected-renewals", month.start],
    enabled,
    staleTime: STALE_MS,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return expectedRenewals([], new Map());
      const base = () =>
        supabase
          .from("organizations")
          .select(COLS)
          .eq("suspended", false)
          .gte("plan_expiry", month.start)
          .lte("plan_expiry", month.end)
          .limit(1000);
      let res = await base().is("deleted_at", null);
      if (res.error) res = await base(); // soft-delete column not there yet
      if (res.error) throw res.error;
      const orgs = (res.data ?? []) as unknown as RenewalOrg[];
      const last = new Map<string, number>();
      if (orgs.length) {
        const h = await supabase
          .from("plan_history")
          .select("org_id, amount, created_at")
          .in(
            "org_id",
            orgs.map((o) => o.id),
          )
          .in("mode", ["upi", "cash"])
          .gt("amount", 0)
          .order("created_at", { ascending: false })
          .limit(5000);
        if (h.error) throw h.error;
        for (const r of (h.data ?? []) as { org_id: string; amount: number }[])
          if (!last.has(r.org_id)) last.set(r.org_id, Number(r.amount));
      }
      return expectedRenewals(orgs, last);
    },
  });
}

export function ExpectedRenewalsButton() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const today = todayIST();
  const month = monthRange(today);
  const q = useExpected(month, open);
  const monthName = new Date(`${month.start}T00:00:00Z`).toLocaleDateString(
    i18n.language === "en" ? "en-IN" : "hi-IN",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
  const link = `${typeof window === "undefined" ? "" : window.location.origin}/app/subscription`;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 rounded-full px-4"
        onClick={() => setOpen(true)}
      >
        <CalendarClock strokeWidth={1.75} aria-hidden />
        {t("sa27.expected.button")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("sa27.expected.title", { month: monthName })}</DialogTitle>
            <DialogDescription>{t("sa27.expected.help")}</DialogDescription>
          </DialogHeader>
          {q.isLoading ? (
            <Skeleton className="h-40 rounded-2xl" />
          ) : q.isError ? (
            <div className="text-center">
              <p className="text-destructive text-sm">{t("sa27.expected.error")}</p>
              <Button
                variant="outline"
                className="mt-3 min-h-11 rounded-full"
                onClick={() => q.refetch()}
              >
                {t("libraries.retry")}
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-brand-gradient text-brand-foreground rounded-2xl p-4">
                <p className="text-sm opacity-90">{t("sa27.expected.total")}</p>
                <p className="text-3xl font-extrabold tracking-tight">
                  {formatINR(q.data?.total ?? 0)}
                </p>
                <p className="text-sm opacity-90">
                  {t("sa27.expected.count", { count: q.data?.rows.length ?? 0 })}
                </p>
              </div>
              {(q.data?.rows.length ?? 0) === 0 ? (
                <p className="text-muted-foreground py-4 text-center text-sm">
                  {t("sa27.expected.empty")}
                </p>
              ) : (
                <ul className="divide-border divide-y">
                  {q.data!.rows.map((r) => {
                    const past = (r.plan_expiry ?? "") < today;
                    return (
                      <li key={r.id} className="flex items-center gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold">{r.name}</p>
                          <p
                            className={
                              past ? "text-destructive text-xs" : "text-muted-foreground text-xs"
                            }
                          >
                            {t(past ? "sa27.expected.ended" : "sa27.expected.ends", {
                              date: formatDate(r.plan_expiry, i18n.language),
                            })}
                            {" · "}
                            {t(
                              r.source === "last"
                                ? "sa27.expected.lastPaid"
                                : "sa27.expected.planPrice",
                            )}
                          </p>
                        </div>
                        <p className="shrink-0 font-bold">{formatINR(r.amount)}</p>
                        <a
                          href={waTo(
                            r.phone,
                            renewalMessage(
                              {
                                owner: r.owner_name,
                                library: r.name,
                                plan: r.plan?.name ?? null,
                                expiry: r.plan_expiry,
                                expiryLabel: formatDate(r.plan_expiry, i18n.language),
                                link,
                              },
                              i18n.language,
                              today,
                            ),
                          )}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={t("sa27.waRenew")}
                          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C4A] dark:text-[#4ADE80]"
                        >
                          <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
