import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { startViewAs } from "@/lib/view-as";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Eye,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Plus,
  Power,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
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
import { LIBRARIES_PAGE_SIZE, formatDate, libraryStatus, type LibraryRow } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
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

  const list = useQuery({
    queryKey: ["libraries", view, page],
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ListResult> => {
      const supabase = getSupabase();
      if (!supabase) return { rows: [], total: 0, binReady: false };
      const from = page * LIBRARIES_PAGE_SIZE;
      const run = (withBin: boolean) => {
        let q = supabase
          .from("organizations")
          .select(withBin ? `${SELECT}, deleted_at` : SELECT, { count: "exact" });
        if (withBin)
          q = view === "bin" ? q.not("deleted_at", "is", null) : q.is("deleted_at", null);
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
              return (
                <li key={org.id} className="bg-card shadow-soft flex flex-col gap-4 rounded-lg p-5">
                  <div className="flex items-start justify-between gap-3">
                    <OrgLogo src={logos.data?.[org.id]} name={org.name} />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold">{org.name}</h2>
                      <p className="text-muted-foreground truncate text-sm">{org.city || "—"}</p>
                    </div>
                    <StatusBadge status={status} />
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
                  <div className="mt-auto flex flex-wrap gap-2">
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
                        queryClient.removeQueries({ queryKey: ["branches"] });
                        queryClient.removeQueries({ queryKey: ["my-org"] });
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
