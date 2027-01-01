import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Brush,
  CalendarDays,
  Coffee,
  Droplets,
  Home,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Wifi,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ExpenseDialog, UpgradeCard } from "@/components/owner/HomeDialogs";
import { ExpenseFormDialog, type ExpenseValues } from "@/components/settings/ExpenseFormDialog";
import { MonthStepper } from "@/components/settings/MonthStepper";
import { formatDate, todayIST } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { formatINR } from "@/lib/booking-helpers";
import {
  EXPENSES_PAGE_SIZE,
  EXPENSE_CATEGORIES,
  byCategory,
  categoryKey,
  groupByDate,
  sumAmounts,
  type ExpenseCategory,
  type ExpenseRow,
} from "@/lib/home-helpers";
import { useExpenses, useMonthExpenses } from "@/lib/home-queries";
import { ExportCsvButton } from "@/components/owner/ExportCsvButton";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/app/expenses")({
  head: () => ({
    meta: [
      { title: "Expenses | LibraryPro" },
      {
        name: "description",
        content: "Daily library expenses: rent, electricity, internet and more.",
      },
      { property: "og:title", content: "Expenses | LibraryPro" },
      {
        property: "og:description",
        content: "Daily library expenses: rent, electricity, internet and more.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const ICONS: Record<ExpenseCategory, LucideIcon> = {
  rent: Home,
  electricity: Zap,
  internet: Wifi,
  cleaning: Brush,
  water: Droplets,
  tea: Coffee,
  other: MoreHorizontal,
};

function Page() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const { branch, limits, isOwner, perms, isLoading, isError } = useBranch();
  const [category, setCategory] = useState<ExpenseCategory | "all">("all");
  const [page, setPage] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ExpenseRow | null>(null);
  const [busy, setBusy] = useState(false);
  const enabled = limits.expenses;
  const allowed = perms.can_view_expenses;
  const [ym, setYm] = useState(todayIST().slice(0, 7));
  const [editing, setEditing] = useState<ExpenseRow | null>(null);
  const month = useMonthExpenses(branch?.id, enabled && allowed, ym);
  const list = useExpenses(branch?.id, category, page, enabled && allowed, ym);
  const editInitial = useMemo(
    () =>
      editing && {
        category: categoryKey(editing.category),
        amount: Number(editing.amount),
        mode: editing.mode,
        spent_on: editing.spent_on,
        note: editing.note,
      },
    [editing],
  );

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-28 rounded-[20px]" />
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-16 rounded-[20px]" />
        ))}
      </div>
    );
  }

  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("menu.expenses")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  if (!allowed) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("menu.expenses")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("staff.noAccess")}</p>
      </section>
    );
  }

  if (!enabled) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">{t("menu.expenses")}</h1>
        <UpgradeCard />
      </div>
    );
  }

  const monthRows = month.data ?? [];
  const today = todayIST();
  const monthTotal = sumAmounts(monthRows);
  const isThisMonth = ym === today.slice(0, 7);
  const todayTotal = sumAmounts(monthRows.filter((r) => r.spent_on === today));
  const canEdit = isOwner && limits.on.expenses;
  const saveEdit = async (v: ExpenseValues): Promise<string | null> => {
    const supabase = getSupabase();
    if (!supabase || !editing) return t("fees.err.FAILED");
    const { error } = await supabase.from("expenses").update(v).eq("id", editing.id);
    if (error) return t("fees.err.FAILED");
    toast.success(t("expenses.saved"));
    await qc.invalidateQueries({ queryKey: ["expenses", branch.id] });
    return null;
  };
  const breakdown = byCategory(monthRows);
  const count = list.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / EXPENSES_PAGE_SIZE));
  const canDelete = isOwner && limits.on.expenses;

  const onDelete = async () => {
    if (!toDelete) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error } = await supabase.from("expenses").delete().eq("id", toDelete.id);
      setBusy(false);
      if (error) {
        toast.error(t("fees.err.FAILED"));
        return;
      }
      toast.success(t("expenses.deleted"));
      setToDelete(null);
      await qc.invalidateQueries({ queryKey: ["expenses", branch.id] });
    } catch (err) {
      showSaveError(err, () => void onDelete());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">{t("menu.expenses")}</h1>
        <div className="flex gap-2">
          {isOwner && branch && <ExportCsvButton kind="expenses" branchId={branch.id} />}
          {limits.on.expenses && (
            <Button className="min-h-11 rounded-full" onClick={() => setAddOpen(true)}>
              <Plus strokeWidth={2} aria-hidden />
              {t("expenses.add")}
            </Button>
          )}
        </div>
      </div>

      <MonthStepper
        value={ym}
        onChange={(v) => {
          setYm(v);
          setPage(0);
        }}
      />

      <div className="grid grid-cols-2 gap-3">
        <div className="shadow-soft rounded-[20px] border border-rose-500/20 bg-rose-50/60 p-4 dark:bg-rose-500/5">
          <Receipt
            className="size-5 text-rose-600 dark:text-rose-400"
            strokeWidth={1.75}
            aria-hidden
          />
          <p className="mt-3 text-2xl leading-tight font-bold text-rose-600 dark:text-rose-400">
            {month.isLoading ? "…" : formatINR(monthTotal)}
          </p>
          <p className="text-muted-foreground text-xs">
            {isThisMonth ? t("expenses.thisMonth") : t("expenses.monthTotal")}
          </p>
        </div>
        <div className="bg-card shadow-soft rounded-[20px] p-4">
          <CalendarDays className="size-5" strokeWidth={1.75} aria-hidden />
          <p className="mt-3 text-2xl leading-tight font-bold">
            {month.isLoading ? "…" : isThisMonth ? formatINR(todayTotal) : monthRows.length}
          </p>
          <p className="text-muted-foreground text-xs">
            {isThisMonth ? t("expenses.today") : t("expenses.entries")}
          </p>
        </div>
      </div>

      {breakdown.length > 0 && (
        <section className="bg-card shadow-soft space-y-3 rounded-[20px] p-4">
          <h2 className="text-base font-bold">{t("expenses.breakdown")}</h2>
          {breakdown.map((b) => {
            const Icon = ICONS[b.category];
            const pct = monthTotal > 0 ? Math.round((b.total / monthTotal) * 100) : 0;
            return (
              <div key={b.category} className="space-y-1">
                <div className="flex items-center gap-2 text-sm">
                  <Icon className="text-muted-foreground size-4" strokeWidth={1.75} aria-hidden />
                  <span className="flex-1">{t(`expenses.cat.${b.category}`)}</span>
                  <span className="font-semibold">{formatINR(b.total)}</span>
                </div>
                <div className="bg-muted h-2 overflow-hidden rounded-full">
                  <div className="h-full rounded-full bg-rose-500" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      <div className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(["all", ...EXPENSE_CATEGORIES] as const).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={category === c}
            onClick={() => {
              setCategory(c);
              setPage(0);
            }}
            className={cn(
              "min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold whitespace-nowrap",
              category === c
                ? "bg-primary text-primary-foreground"
                : "bg-card border border-black/5 dark:border-white/10",
            )}
          >
            {c === "all" ? t("fees.all") : t(`expenses.cat.${c}`)}
          </button>
        ))}
      </div>

      <section className="space-y-3">
        {list.isError && <p className="text-destructive text-sm">{t("expenses.loadError")}</p>}
        {list.isLoading &&
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 rounded-[20px]" />)}
        {!list.isLoading && (list.data?.rows ?? []).length === 0 && (
          <p className="bg-card shadow-soft text-muted-foreground rounded-[20px] px-6 py-10 text-center text-sm">
            {t("expenses.empty")}
          </p>
        )}
        {groupByDate(list.data?.rows ?? []).map((g) => (
          <div key={g.date} className="space-y-2">
            <p className="text-muted-foreground px-1 text-xs font-semibold">
              {formatDate(g.date, i18n.language)}
            </p>
            <div className="bg-card shadow-soft divide-border divide-y rounded-[20px]">
              {g.rows.map((r) => {
                const k = categoryKey(r.category);
                const Icon = ICONS[k];
                return (
                  <div key={r.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="bg-muted flex size-11 shrink-0 items-center justify-center rounded-full">
                      <Icon className="size-5" strokeWidth={1.75} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{t(`expenses.cat.${k}`)}</p>
                      {r.note && <p className="text-muted-foreground truncate text-xs">{r.note}</p>}
                    </div>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        r.mode === "upi"
                          ? "bg-primary/10 text-primary"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {t(`fees.${r.mode}`)}
                    </span>
                    <p className="font-bold text-rose-600 dark:text-rose-400">
                      −{formatINR(Number(r.amount))}
                    </p>
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={t("expenses.edit")}
                        onClick={() => setEditing(r)}
                        className="text-muted-foreground hover:text-foreground flex size-10 shrink-0 items-center justify-center rounded-full"
                      >
                        <Pencil className="size-4" strokeWidth={1.75} aria-hidden />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        aria-label={t("expenses.delete")}
                        onClick={() => setToDelete(r)}
                        className="text-muted-foreground hover:text-destructive flex size-11 shrink-0 items-center justify-center rounded-full"
                      >
                        <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        {pages > 1 && (
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
            >
              {t("students.prev")}
            </Button>
            <span className="text-muted-foreground text-sm">
              {page + 1} / {pages}
            </span>
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={page + 1 >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t("students.next")}
            </Button>
          </div>
        )}
      </section>

      <ExpenseDialog open={addOpen} onOpenChange={setAddOpen} />
      <ExpenseFormDialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        title={t("expenses.edit")}
        categories={EXPENSE_CATEGORIES}
        labelFor={(c) => t(`expenses.cat.${categoryKey(c)}`)}
        initial={editInitial}
        onSave={saveEdit}
      />
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && !busy && setToDelete(null)}>
        <AlertDialogContent className="rounded-[20px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("expenses.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete &&
                t("expenses.deleteHelp", {
                  amount: formatINR(Number(toDelete.amount)),
                  category: t(`expenses.cat.${categoryKey(toDelete.category)}`),
                })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 rounded-full" disabled={busy}>
              {t("students.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground min-h-11 rounded-full"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void onDelete();
              }}
            >
              {t("expenses.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
