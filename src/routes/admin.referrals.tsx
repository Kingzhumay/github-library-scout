import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, CheckCircle2, Clock, Database, Gift, Search, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { isMissingColumn } from "@/lib/db-errors";
import {
  filterAdminReferrals,
  istDate,
  summarizeAdminReferrals,
  toAdminReferralRows,
  type AdminReferralFilter,
  type AdminReferralRow,
  type ReferralStatus,
} from "@/lib/referral-helpers";
import { isMissingReferral } from "@/lib/subscription-pricing";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { STALE_MS } from "@/lib/refresh";

export const Route = createFileRoute("/admin/referrals")({
  head: () => ({
    meta: [
      { title: "Referrals | LibraryPro" },
      { name: "description", content: "Which library brought which, and their referral rewards." },
      { property: "og:title", content: "Referrals | LibraryPro" },
      {
        property: "og:description",
        content: "Which library brought which, and their referral rewards.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type Result = { ready: boolean; rows: AdminReferralRow[] };

const SELECT =
  "id, status, amount, created_at, earned_at, used_at, referrer_org_id, referred_org_id, " +
  "referrer:organizations!referral_rewards_referrer_org_id_fkey(id, name, city, referral_code, deleted_at), " +
  "referred:organizations!referral_rewards_referred_org_id_fkey(id, name, city, phone, referred_at, deleted_at)";

/** The 13E-1 referrals migration isn't run yet. */
function notReady(err: { code?: string; message?: string }): boolean {
  return (
    isMissingReferral(err) ||
    isMissingColumn(err, "referral_code") ||
    isMissingColumn(err, "referred_at") ||
    isMissingColumn(err, "deleted_at") ||
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    err.code === "PGRST200"
  );
}

const FILTERS: readonly AdminReferralFilter[] = ["all", "pending", "earned", "used", "void"];

const STATUS_STYLE: Record<ReferralStatus, { icon: typeof Clock; cls: string }> = {
  pending: { icon: Clock, cls: "bg-muted text-muted-foreground" },
  earned: { icon: Gift, cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  used: { icon: CheckCircle2, cls: "bg-primary/15 text-primary" },
  void: { icon: XCircle, cls: "bg-destructive/10 text-destructive" },
};

function Page() {
  const { t, i18n } = useTranslation();
  const [filter, setFilter] = useState<AdminReferralFilter>("all");
  const [search, setSearch] = useState("");

  const q = useQuery({
    queryKey: ["admin-referrals"],
    staleTime: STALE_MS,
    queryFn: async (): Promise<Result> => {
      const supabase = getSupabase();
      if (!supabase) return { ready: false, rows: [] };
      const res = await supabase
        .from("referral_rewards")
        .select(SELECT)
        .order("created_at", { ascending: false })
        .limit(2000);
      if (res.error) {
        if (notReady(res.error)) return { ready: false, rows: [] };
        throw res.error;
      }
      return { ready: true, rows: toAdminReferralRows(res.data) };
    },
  });

  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  const summary = useMemo(() => summarizeAdminReferrals(rows), [rows]);
  const shown = useMemo(() => filterAdminReferrals(rows, filter, search), [rows, filter, search]);
  const count = (f: AdminReferralFilter) =>
    f === "all" ? rows.length : rows.filter((r) => r.status === f).length;
  const date = (ts: string | null) => formatDate(istDate(ts), i18n.language);
  const libName = (n: string | null, deleted: boolean) =>
    `${n || t("referrals.unknownLibrary")}${deleted ? ` (${t("adminReferrals.deleted")})` : ""}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.referrals")}</h1>
        <p className="text-muted-foreground mt-2 text-sm">{t("adminReferrals.subtitle")}</p>
      </div>

      {q.isLoading ? (
        <div className="space-y-4" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-20 rounded-lg" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-lg" />
        </div>
      ) : q.isError ? (
        <div className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
          <p className="text-destructive text-sm">{t("adminReferrals.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => void q.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : !q.data?.ready ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-14 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Database className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("adminReferrals.pendingTitle")}</h2>
          <p className="text-muted-foreground mt-2 max-w-md text-sm">
            {t("adminReferrals.pendingHelp")}
          </p>
          <code className="bg-muted mt-3 rounded-md px-2 py-1 text-xs break-all">
            20261225180000_referrals.sql
          </code>
        </section>
      ) : (
        <>
          <section
            className="grid grid-cols-2 gap-3 lg:grid-cols-4"
            aria-label={t("referrals.summary")}
          >
            {[
              {
                label: t("adminReferrals.statTotal"),
                value: String(summary.total),
                sub: t("adminReferrals.statReferrers", { count: summary.referrers }),
              },
              { label: t("adminReferrals.statWaiting"), value: String(summary.pending) },
              {
                label: t("adminReferrals.statOwed"),
                value: formatINR(summary.owedAmount),
                sub: t("adminReferrals.statCount", { count: summary.earned }),
              },
              {
                label: t("adminReferrals.statGiven"),
                value: formatINR(summary.usedAmount),
                sub: t("adminReferrals.statCount", { count: summary.used }),
              },
            ].map((x) => (
              <div key={x.label} className="bg-card shadow-soft rounded-lg p-4">
                <p className="text-muted-foreground text-xs">{x.label}</p>
                <p className="mt-1 text-xl font-bold">{x.value}</p>
                {x.sub && <p className="text-muted-foreground mt-0.5 text-xs">{x.sub}</p>}
              </div>
            ))}
          </section>

          {rows.length === 0 ? (
            <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center">
              <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
                <Gift className="size-7" strokeWidth={1.75} aria-hidden />
              </div>
              <h2 className="text-lg font-semibold">{t("adminReferrals.empty")}</h2>
              <p className="text-muted-foreground mt-2 max-w-sm text-sm">
                {t("adminReferrals.emptyHelp")}
              </p>
            </section>
          ) : (
            <section className="space-y-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                <div
                  className="lp-chip-scroll relative -mx-1 flex gap-2 overflow-x-auto px-1"
                  role="group"
                  aria-label={t("adminReferrals.filterLabel")}
                >
                  {FILTERS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={filter === f}
                      onClick={() => setFilter(f)}
                      className={cn(
                        "min-h-10 shrink-0 rounded-full px-4 text-sm font-medium whitespace-nowrap transition-colors",
                        filter === f
                          ? "bg-primary text-primary-foreground"
                          : "bg-card text-muted-foreground hover:text-foreground border border-black/5 dark:border-white/10",
                      )}
                    >
                      {t(`adminReferrals.filter.${f}`)} · {count(f)}
                    </button>
                  ))}
                </div>
                <div className="relative lg:ml-auto lg:w-72">
                  <Search
                    className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
                    aria-hidden
                  />
                  <Input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t("adminReferrals.search")}
                    aria-label={t("adminReferrals.search")}
                    className="min-h-11 rounded-full pl-10"
                  />
                </div>
              </div>

              {shown.length === 0 ? (
                <p className="bg-card shadow-soft text-muted-foreground rounded-lg px-6 py-10 text-center text-sm">
                  {t("adminReferrals.noMatch")}
                </p>
              ) : (
                <ul className="grid gap-3 lg:grid-cols-2">
                  {shown.map((r) => {
                    const st = STATUS_STYLE[r.status];
                    const when =
                      r.status === "used" ? r.used_at : r.status === "earned" ? r.earned_at : null;
                    return (
                      <li key={r.id} className="bg-card shadow-soft space-y-3 rounded-lg p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-muted-foreground text-xs">
                              {t("adminReferrals.referrer")}
                            </p>
                            <p className="truncate font-semibold">
                              {libName(r.referrer.name, r.referrer.deleted)}
                            </p>
                            <p className="text-muted-foreground text-xs">
                              {[r.referrer.city, r.referrer.code && `#${r.referrer.code}`]
                                .filter(Boolean)
                                .join(" · ")}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
                                st.cls,
                              )}
                            >
                              <st.icon className="size-3.5" strokeWidth={2} aria-hidden />
                              {t(`adminReferrals.status.${r.status}`)}
                            </span>
                            <p className="mt-1 text-sm font-bold">{formatINR(r.amount)}</p>
                            {when && <p className="text-muted-foreground text-xs">{date(when)}</p>}
                          </div>
                        </div>
                        <div className="text-muted-foreground flex items-center gap-2 text-xs">
                          <ArrowDown className="size-3.5" aria-hidden />
                          {t("adminReferrals.brought")}
                        </div>
                        <div className="bg-muted/60 rounded-md px-3 py-2">
                          <p className="truncate font-medium">
                            {libName(r.referred.name, r.referred.deleted)}
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {[r.referred.city, t("referrals.joinedOn", { date: date(r.joined_at) })]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
