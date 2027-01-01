import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { startViewAs } from "@/lib/view-as";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BadgeCheck,
  Building2,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Eye,
  KeyRound,
  LayoutDashboard,
  Loader2,
  MessageCircle,
  StickyNote,
  TimerReset,
  TrendingDown,
  Plus,
  Power,
  SlidersHorizontal,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LibraryFormContext } from "@/components/layout/LibraryDialog";
import {
  ExtendExpiryDialog,
  LibraryDetailsDialog,
  type ExtendPayment,
} from "@/components/admin/LibraryDialogs";
import { historyPeriod } from "@/lib/income-helpers";
import { ResetPasswordDialog } from "@/components/admin/ResetPasswordDialog";
import { OrgLogo } from "@/components/admin/OrgLogoPicker";
import { useOrgLogos } from "@/lib/org-logo";
import { ExpiryTimer } from "@/components/layout/ExpiryTimer";
import { StatusBadge } from "@/components/admin/StatusBadge";
import {
  LIBRARIES_PAGE_SIZE,
  formatDate,
  libraryStatus,
  todayIST,
  type LibraryRow,
} from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
import { useExpiringDays } from "@/lib/platform-settings";
import { cn } from "@/lib/utils";
import { ReceivingButton } from "@/components/admin/ReceivingButton";
import { ExpectedRenewalsButton } from "@/components/admin/ExpectedRenewalsButton";
import { UsageAlertBanner } from "@/components/admin/UsageAlertBanner";
import { LibraryNoteDialog } from "@/components/admin/LibraryNoteDialog";
import { SuspendServicesDialog } from "@/components/admin/SuspendServicesDialog";
import {
  INACTIVE_DAYS,
  LIBRARY_FILTERS,
  expiringUntil,
  inactiveDays,
  isExpiringSoon,
  isFollowUpDue,
  isInactive,
  renewalMessage,
  waTo,
  type LibraryFilter,
} from "@/lib/library-insights";
import {
  usePaidLibraries,
  useLibraryActivity,
  useLibraryNotes,
} from "@/lib/library-insights-queries";
import { DeleteLibraryDialog } from "@/components/admin/DeleteLibraryDialog";
import { deleteLibraryForever } from "@/lib/delete-library.functions";
import {
  deleteLibraryErrorCode,
  isMissingDeletedAt,
  isPurgeDue,
  restoreDaysLeft,
} from "@/lib/library-delete";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [
      { title: "Libraries | LibraryPro" },
      { name: "description", content: "All libraries on LibraryPro and their plan status." },
      { property: "og:title", content: "Libraries | LibraryPro" },
      { property: "og:description", content: "All libraries on LibraryPro and their plan status." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const SELECT =
  "id, name, owner_name, phone, city, plan_id, plan_expiry, suspended, created_at, plan:plans(name, price)";

type View = "active" | "bin";
type ListResult = { rows: LibraryRow[]; total: number; binReady: boolean };

async function accessToken(): Promise<string> {
  const supabase = getSupabase();
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const token = data.session?.access_token;
  if (!token) throw new Error("LP_UNAUTHORIZED");
  return token;
}

async function audit(action: string, orgId: string) {
  const supabase = getSupabase();
  if (!supabase) return;
  const { data } = await supabase.auth.getUser();
  // Best effort: the change itself already succeeded.
  await supabase.from("audit_log").insert({
    org_id: orgId,
    user_id: data.user?.id ?? null,
    action,
    entity: "organization",
    entity_id: orgId,
  });
}

function Page() {
  const { t, i18n } = useTranslation();
  const logos = useOrgLogos();
  const openForm = useContext(LibraryFormContext);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(0);
  const [details, setDetails] = useState<LibraryRow | null>(null);
  const [extending, setExtending] = useState<LibraryRow | null>(null);
  const [resetting, setResetting] = useState<LibraryRow | null>(null);
  const [view, setView] = useState<View>("active");
  const [deleting, setDeleting] = useState<LibraryRow | null>(null);
  const [purging, setPurging] = useState<LibraryRow | null>(null);
  const callForever = useServerFn(deleteLibraryForever);
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [noting, setNoting] = useState<LibraryRow | null>(null);
  // Step 8.8a: which services stay on while this suspended library is paused.
  const [servicing, setServicing] = useState<LibraryRow | null>(null);
  const notes = useLibraryNotes();
  const activity = useLibraryActivity();
  const paid = usePaidLibraries();
  const today = todayIST();
  // Step 4.1: Super Admin's "ending soon" window (default 7), from the cached settings read.
  const { days: expiringDays, ready: daysReady } = useExpiringDays();

  // Ids for the Inactive / Follow-up filters, worked out on the phone from two tiny queries.
  const inactiveIds = useMemo(() => {
    if (!activity.data) return null;
    const now = new Date();
    return [...activity.data.values()]
      .filter((a) =>
        isInactive(
          {
            created_at: a.created_at ?? "",
            plan_expiry: a.plan_expiry ?? null,
            suspended: a.suspended,
          },
          a,
          now,
        ),
      )
      .map((a) => a.org_id);
  }, [activity.data]);
  const followUpIds = useMemo(
    () =>
      notes.data
        ? [...notes.data.values()].filter((n) => isFollowUpDue(n, today)).map((n) => n.org_id)
        : null,
    [notes.data, today],
  );
  const filterIds =
    filter === "inactive" ? inactiveIds : filter === "followup" ? followUpIds : null;

  const expiringCount = useQuery({
    queryKey: ["libraries", "expiring-count", today, expiringDays],
    enabled: daysReady,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<number> => {
      const supabase = getSupabase();
      if (!supabase) return 0;
      const run = (withBin: boolean) => {
        let q = supabase
          .from("organizations")
          .select("id", { count: "exact", head: true })
          .eq("suspended", false)
          .gte("plan_expiry", today)
          .lte("plan_expiry", expiringUntil(today, expiringDays));
        if (withBin) q = q.is("deleted_at", null);
        return q;
      };
      let res = await run(true);
      if (res.error && isMissingDeletedAt(res.error)) res = await run(false);
      if (res.error) throw res.error;
      return res.count ?? 0;
    },
  });

  const list = useQuery({
    queryKey: [
      "libraries",
      view,
      page,
      view === "active" ? filter : "all",
      filterIds?.join(",") ?? "",
      view === "active" && filter === "expiring" ? expiringDays : 0,
    ],
    enabled: daysReady || view !== "active" || filter !== "expiring",
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ListResult> => {
      const supabase = getSupabase();
      if (!supabase) return { rows: [], total: 0, binReady: false };
      const from = page * LIBRARIES_PAGE_SIZE;
      const f = view === "active" ? filter : "all";
      if ((f === "inactive" || f === "followup") && !filterIds?.length)
        return { rows: [], total: 0, binReady: true };
      const run = (withBin: boolean) => {
        let q = supabase
          .from("organizations")
          .select(withBin ? `${SELECT}, deleted_at` : SELECT, { count: "exact" });
        if (withBin)
          q = view === "bin" ? q.not("deleted_at", "is", null) : q.is("deleted_at", null);
        if (f === "expiring")
          return q
            .eq("suspended", false)
            .gte("plan_expiry", today)
            .lte("plan_expiry", expiringUntil(today, expiringDays))
            .order("plan_expiry", { ascending: true })
            .range(from, from + LIBRARIES_PAGE_SIZE - 1);
        if (filterIds) q = q.in("id", filterIds);
        return q
          .order(withBin && view === "bin" ? "deleted_at" : "created_at", { ascending: false })
          .range(from, from + LIBRARIES_PAGE_SIZE - 1);
      };
      const first = await run(true);
      if (first.error && isMissingDeletedAt(first.error)) {
        // 13C-3 migration not applied yet: no recycle bin, list works as before.
        if (view === "bin") return { rows: [], total: 0, binReady: false };
        const plain = await run(false);
        if (plain.error) throw plain.error;
        return {
          rows: (plain.data ?? []) as unknown as LibraryRow[],
          total: plain.count ?? 0,
          binReady: false,
        };
      }
      if (first.error) throw first.error;
      return {
        rows: (first.data ?? []) as unknown as LibraryRow[],
        total: first.count ?? 0,
        binReady: true,
      };
    },
  });

  const binCount = useQuery({
    queryKey: ["libraries", "bin-count"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<number | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { count, error } = await supabase
        .from("organizations")
        .select("id", { count: "exact", head: true })
        .not("deleted_at", "is", null);
      if (error) {
        if (isMissingDeletedAt(error)) return null;
        throw error;
      }
      return count ?? 0;
    },
  });
  const binReady = binCount.data !== null && binCount.data !== undefined;

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["libraries"] });
    void queryClient.invalidateQueries({ queryKey: ["income"] });
  };

  const moveToBin = async (org: LibraryRow) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("LP_NOT_CONFIGURED");
    const { error } = await supabase
      .from("organizations")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", org.id);
    if (error) throw new Error(isMissingDeletedAt(error) ? "LP_MIGRATION_PENDING" : "LP_FAILED");
    await audit("library_deleted", org.id).catch(() => {});
    setDetails(null);
    await refreshAll();
    toast(t("libraryDelete.moved", { name: org.name }));
  };

  const restore = useMutation({
    mutationFn: async (org: LibraryRow) => {
      const supabase = getSupabase();
      if (!supabase) throw new Error("LP_NOT_CONFIGURED");
      const { error } = await supabase
        .from("organizations")
        .update({ deleted_at: null })
        .eq("id", org.id);
      if (error) throw error;
      await audit("library_restored", org.id).catch(() => {});
      return org;
    },
    onSuccess: async (org) => {
      await refreshAll();
      toast(t("libraryDelete.restored", { name: org.name }));
    },
    onError: () => toast(t("libraries.saveFailed")),
  });

  const removeForever = async (org: LibraryRow) => {
    const res = await callForever({ data: { accessToken: await accessToken(), orgId: org.id } });
    await refreshAll();
    void queryClient.invalidateQueries({ queryKey: ["org-logos"] });
    toast(t("libraryDelete.gone", { name: org.name }));
    if (res.loginsLeft > 0) toast(t("libraryDelete.loginsLeft", { count: res.loginsLeft }));
  };

  // 30 days in the bin → removed for good the next time the Super Admin opens the bin (no cron).
  const autoPurged = useRef(new Set<string>());
  useEffect(() => {
    if (view !== "bin" || !list.data?.binReady) return;
    const due = list.data.rows.filter(
      (r) => isPurgeDue(r.deleted_at ?? null) && !autoPurged.current.has(r.id),
    );
    if (!due.length) return;
    void (async () => {
      for (const org of due) {
        autoPurged.current.add(org.id);
        try {
          await callForever({ data: { accessToken: await accessToken(), orgId: org.id } });
          toast(t("libraryDelete.autoGone", { name: org.name }));
        } catch (err) {
          toast(t(`libraryDelete.err.${deleteLibraryErrorCode(err)}`));
        }
      }
      await refreshAll();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, list.data]);

  const update = async (
    org: LibraryRow,
    patch: Partial<Pick<LibraryRow, "suspended" | "plan_expiry">>,
  ) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("not configured");
    const { error } = await supabase.from("organizations").update(patch).eq("id", org.id);
    if (error) throw error;
    await queryClient.invalidateQueries({ queryKey: ["libraries"] });
  };

  const toggle = useMutation({
    mutationFn: async (org: LibraryRow) => {
      await update(org, { suspended: !org.suspended });
      await audit(org.suspended ? "library_activated" : "library_suspended", org.id).catch(
        () => {},
      );
      return org;
    },
    onSuccess: (org) =>
      toast(t(org.suspended ? "libraries.activated" : "libraries.suspendedToast")),
    onError: () => toast(t("libraries.saveFailed")),
  });

  const saveExpiry = async (org: LibraryRow, expiry: string, pay: ExtendPayment) => {
    // Also record it in Income so the same payment isn't entered twice.
    const period = historyPeriod(org.plan_expiry, expiry);
    if (period) {
      const supabase = getSupabase();
      if (!supabase) throw new Error("no supabase");
      const { error } = await supabase.from("plan_history").insert({
        org_id: org.id,
        type: pay.type,
        mode: pay.mode,
        amount: pay.amount,
        days: period.days,
        start_date: period.start,
        end_date: period.end,
        note: "Extended from Libraries",
      });
      if (error) throw error;
    }
    await update(org, { plan_expiry: expiry });
    void queryClient.invalidateQueries({ queryKey: ["income"] });
    await audit("library_expiry_extended", org.id).catch(() => {});
    toast(t("libraries.expirySaved"));
  };

  const reduceExpiry = async (org: LibraryRow, expiry: string) => {
    // Only the date moves; payments already in Income are left as they are.
    await update(org, { plan_expiry: expiry });
    void queryClient.invalidateQueries({ queryKey: ["income"] });
    await audit("library_expiry_reduced", org.id).catch(() => {});
    toast(t("libraries.expirySaved"));
  };

  const rows = list.data?.rows ?? [];
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / LIBRARIES_PAGE_SIZE));

  return (
    <div className="space-y-6">
      {/* Step 2.1: free-plan usage alert (70% amber / 90% red), cached meters only. */}
      <UsageAlertBanner />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.libraries")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">
            {list.isSuccess && total > 0 && view === "active"
              ? t("libraries.count", { count: total })
              : t("libraries.subtitle")}
          </p>
        </div>
        <Button
          onClick={openForm}
          className="bg-brand-gradient text-brand-foreground shadow-glow min-h-11 rounded-full px-5 lg:hidden"
        >
          <Plus strokeWidth={1.75} aria-hidden />
          {t("actions.addLibrary")}
        </Button>
      </div>

      {/* 27 Dec: Pay here (receiving QR) + this month's expected renewals, both as popups. */}
      <div className="flex flex-wrap gap-2">
        <ReceivingButton />
        <ExpectedRenewalsButton />
      </div>

      {binReady && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("libraryDelete.tabs")}>
          {(["active", "bin"] as const).map((v) => (
            <Button
              key={v}
              role="tab"
              aria-selected={view === v}
              variant={view === v ? "default" : "outline"}
              size="sm"
              className="min-h-10 rounded-full"
              onClick={() => {
                setView(v);
                setPage(0);
              }}
            >
              {v === "bin" && <Trash2 strokeWidth={1.75} aria-hidden />}
              {v === "active"
                ? t("libraryDelete.tabActive")
                : t("libraryDelete.tabBin", { count: binCount.data ?? 0 })}
            </Button>
          ))}
        </div>
      )}

      {view === "active" && (
        <div
          className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
          role="tablist"
          aria-label={t("sa27.filter.label")}
        >
          {LIBRARY_FILTERS.filter(
            (f) =>
              (f !== "inactive" || activity.data !== null) &&
              (f !== "followup" || notes.data !== null),
          ).map((f) => {
            const count =
              f === "expiring"
                ? expiringCount.data
                : f === "inactive"
                  ? inactiveIds?.length
                  : f === "followup"
                    ? followUpIds?.length
                    : undefined;
            return (
              <Button
                key={f}
                role="tab"
                aria-selected={filter === f}
                variant={filter === f ? "default" : "outline"}
                size="sm"
                className="min-h-10 shrink-0 rounded-full"
                onClick={() => {
                  setFilter(f);
                  setPage(0);
                }}
              >
                {f === "expiring" && <TimerReset strokeWidth={1.75} aria-hidden />}
                {f === "inactive" && <TrendingDown strokeWidth={1.75} aria-hidden />}
                {f === "followup" && <StickyNote strokeWidth={1.75} aria-hidden />}
                {t(`sa27.filter.${f}`, { days: f === "expiring" ? expiringDays : INACTIVE_DAYS })}
                {count !== undefined && count > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 text-[11px] font-bold",
                      filter === f ? "bg-background/25" : "bg-muted",
                    )}
                  >
                    {count}
                  </span>
                )}
              </Button>
            );
          })}
        </div>
      )}

      {list.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-48 rounded-lg" />
          ))}
        </div>
      ) : list.isError ? (
        <div className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
          <p className="text-destructive text-sm">{t("libraries.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => list.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : view === "bin" ? (
        total === 0 ? (
          <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center">
            <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
              <Trash2 className="size-7" strokeWidth={1.75} aria-hidden />
            </div>
            <h2 className="text-lg font-semibold">{t("libraryDelete.binEmpty")}</h2>
            <p className="text-muted-foreground mt-2 max-w-sm text-sm leading-relaxed">
              {t("libraryDelete.binEmptyHelp")}
            </p>
          </section>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((org) => {
              const left = org.deleted_at ? restoreDaysLeft(org.deleted_at) : 0;
              const busy = restore.isPending && restore.variables?.id === org.id;
              return (
                <li key={org.id} className="bg-card shadow-soft flex flex-col gap-4 rounded-lg p-5">
                  <div className="flex items-start gap-3">
                    <OrgLogo src={logos.data?.[org.id]} name={org.name} />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold">{org.name}</h2>
                      <p className="text-muted-foreground truncate text-sm">
                        {org.owner_name} · {org.phone}
                      </p>
                    </div>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div className="min-w-0">
                      <dt className="text-muted-foreground text-xs">
                        {t("libraryDelete.deletedOn")}
                      </dt>
                      <dd>{formatDate(org.deleted_at?.slice(0, 10) ?? null, i18n.language)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground text-xs">{t("libraries.plan")}</dt>
                      <dd className="truncate">{org.plan?.name ?? "—"}</dd>
                    </div>
                  </dl>
                  <p className="text-destructive text-sm font-medium">
                    {left > 0
                      ? t("libraryDelete.daysLeft", { count: left })
                      : t("libraryDelete.dueNow")}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || left === 0}
                      className="min-h-10 rounded-full"
                      onClick={() => restore.mutate(org)}
                    >
                      {busy ? (
                        <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
                      ) : (
                        <RotateCcw strokeWidth={1.75} aria-hidden />
                      )}
                      {t("libraryDelete.restore")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive min-h-10 rounded-full"
                      onClick={() => setPurging(org)}
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden />
                      {t("libraryDelete.forever")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : total === 0 && filter !== "all" ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-14 text-center">
          <h2 className="text-lg font-semibold">
            {t(`sa27.empty.${filter}`, { days: expiringDays })}
          </h2>
          <Button
            variant="outline"
            className="mt-5 min-h-11 rounded-full"
            onClick={() => setFilter("all")}
          >
            {t("sa27.filter.showAll")}
          </Button>
        </section>
      ) : total === 0 ? (
        <section
          className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center"
          aria-labelledby="libraries-empty"
        >
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Building2 className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 id="libraries-empty" className="text-lg font-semibold">
            {t("libraries.empty")}
          </h2>
          <p className="text-muted-foreground mt-2 max-w-sm text-sm leading-relaxed">
            {t("libraries.emptyHelp")}
          </p>
          <Button onClick={openForm} className="mt-6 min-h-11 rounded-full px-5">
            <Plus strokeWidth={1.75} aria-hidden />
            {t("actions.addLibrary")}
          </Button>
        </section>
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((org) => {
              const status = libraryStatus(org);
              const busy = toggle.isPending && toggle.variables?.id === org.id;
              const note = notes.data?.get(org.id);
              const act = activity.data?.get(org.id);
              const sleepy = !!activity.data && isInactive(org, act);
              const soon = isExpiringSoon(org, today, expiringDays);
              const remind = status === "new" || status === "expired" || soon;
              const waText = renewalMessage(
                {
                  owner: org.owner_name,
                  library: org.name,
                  plan: org.plan?.name ?? null,
                  expiry: org.plan_expiry,
                  expiryLabel: formatDate(org.plan_expiry, i18n.language),
                  link: `${typeof window === "undefined" ? "" : window.location.origin}/app/subscription`,
                },
                i18n.language,
                today,
              );
              return (
                <li key={org.id} className="bg-card shadow-soft flex flex-col gap-4 rounded-lg p-5">
                  <div className="flex items-start justify-between gap-3">
                    <OrgLogo src={logos.data?.[org.id]} name={org.name} />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold">{org.name}</h2>
                      <p className="text-muted-foreground truncate text-sm">{org.city || "—"}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <StatusBadge status={status} />
                      {paid.data?.has(org.id) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <BadgeCheck className="size-3.5" strokeWidth={2} aria-hidden />
                          {t("sa27.paid")}
                        </span>
                      )}
                    </div>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div className="min-w-0">
                      <dt className="text-muted-foreground text-xs">{t("libraries.ownerShort")}</dt>
                      <dd className="truncate">{org.owner_name}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground text-xs">
                        {t("libraries.mobileShort")}
                      </dt>
                      <dd>
                        <a
                          href={`tel:+91${org.phone}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {org.phone}
                        </a>
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground text-xs">{t("libraries.plan")}</dt>
                      <dd className="truncate">{org.plan?.name ?? "—"}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-muted-foreground text-xs">{t("libraries.expiresOn")}</dt>
                      <dd>{formatDate(org.plan_expiry, i18n.language)}</dd>
                    </div>
                  </dl>
                  <ExpiryTimer expiry={org.plan_expiry} className="self-start" />
                  {sleepy && (
                    <p className="flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                      <TrendingDown className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                      {t("sa27.inactiveLine", { count: inactiveDays(org, act) })}
                    </p>
                  )}
                  {note && (note.note || note.follow_up_on) && (
                    <button
                      type="button"
                      onClick={() => setNoting(org)}
                      className="bg-muted rounded-xl px-3 py-2 text-left text-sm"
                    >
                      {note.note && <span className="block break-words">{note.note}</span>}
                      {note.follow_up_on && (
                        <span
                          className={cn(
                            "mt-0.5 block text-xs font-semibold",
                            isFollowUpDue(note, today)
                              ? "text-destructive"
                              : "text-muted-foreground",
                          )}
                        >
                          {t("sa27.note.on", {
                            date: formatDate(note.follow_up_on, i18n.language),
                          })}
                        </span>
                      )}
                    </button>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2">
                    {remind && !org.suspended && (
                      <Button
                        asChild
                        size="sm"
                        className="min-h-10 rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                      >
                        <a href={waTo(org.phone, waText)} target="_blank" rel="noreferrer">
                          <MessageCircle strokeWidth={1.75} aria-hidden />
                          {t(status === "new" ? "sa27.waFirst" : "sa27.waRenew")}
                        </a>
                      </Button>
                    )}
                    {notes.data !== null && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-10 rounded-full"
                        onClick={() => setNoting(org)}
                      >
                        <StickyNote strokeWidth={1.75} aria-hidden />
                        {t("sa27.note.button")}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 rounded-full"
                      onClick={() => setDetails(org)}
                    >
                      <Eye strokeWidth={1.75} aria-hidden />
                      {t("libraries.view")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 rounded-full"
                      onClick={() => setExtending(org)}
                    >
                      <CalendarPlus strokeWidth={1.75} aria-hidden />
                      {t("libraries.extend")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 rounded-full"
                      onClick={() => {
                        startViewAs({ id: org.id, name: org.name });
                        // 30 Dec: drop every list from an earlier view, so this library
                        // always opens with its own fresh data (never an old empty list).
                        queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
                        void navigate({ to: "/app" });
                      }}
                    >
                      <LayoutDashboard strokeWidth={1.75} aria-hidden />
                      {t("viewAs.open")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-10 rounded-full"
                      onClick={() => setResetting(org)}
                    >
                      <KeyRound strokeWidth={1.75} aria-hidden />
                      {t("resetPw.button")}
                    </Button>
                    {org.suspended && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="min-h-10 rounded-full"
                        onClick={() => setServicing(org)}
                      >
                        <SlidersHorizontal strokeWidth={1.75} aria-hidden />
                        {t("x88.button")}
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      className={
                        org.suspended
                          ? "min-h-10 rounded-full"
                          : "text-destructive min-h-10 rounded-full"
                      }
                      onClick={() => {
                        if (
                          org.suspended ||
                          window.confirm(t("libraries.suspendConfirm", { name: org.name }))
                        )
                          toggle.mutate(org);
                      }}
                    >
                      {busy ? (
                        <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
                      ) : (
                        <Power strokeWidth={1.75} aria-hidden />
                      )}
                      {t(org.suspended ? "libraries.activate" : "libraries.suspend")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          {pages > 1 && (
            <nav
              className="flex items-center justify-center gap-3"
              aria-label={t("libraries.pagination")}
            >
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft strokeWidth={1.75} aria-hidden />
                {t("libraries.prev")}
              </Button>
              <span className="text-muted-foreground text-sm">
                {t("libraries.pageOf", { page: page + 1, pages })}
              </span>
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                disabled={page + 1 >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                {t("libraries.next")}
                <ChevronRight strokeWidth={1.75} aria-hidden />
              </Button>
            </nav>
          )}
        </>
      )}

      <LibraryDetailsDialog
        library={details}
        onOpenChange={(o) => !o && setDetails(null)}
        onDelete={(org) => setDeleting(org)}
      />
      <DeleteLibraryDialog
        mode="bin"
        library={deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        onConfirm={() => moveToBin(deleting!)}
      />
      <DeleteLibraryDialog
        mode="forever"
        library={purging}
        onOpenChange={(o) => !o && setPurging(null)}
        onConfirm={() => removeForever(purging!)}
      />
      <SuspendServicesDialog library={servicing} onOpenChange={(o) => !o && setServicing(null)} />
      <LibraryNoteDialog
        library={noting}
        note={noting ? notes.data?.get(noting.id) : undefined}
        onOpenChange={(o) => !o && setNoting(null)}
      />
      <ResetPasswordDialog library={resetting} onOpenChange={(o) => !o && setResetting(null)} />
      <ExtendExpiryDialog
        library={extending}
        onOpenChange={(o) => !o && setExtending(null)}
        onReduce={reduceExpiry}
        onSave={saveExpiry}
      />
    </div>
  );
}
