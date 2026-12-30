import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, Receipt, Trash2, Wallet } from "lucide-react";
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
import { ExpenseFormDialog } from "@/components/settings/ExpenseFormDialog";
import { MonthStepper, NeedsDbUpdate } from "@/components/settings/MonthStepper";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { groupByDate } from "@/lib/home-helpers";
import {
  NeedsMigration,
  PLATFORM_EXPENSE_CATEGORIES,
  monthTotal,
  platformCategoryKey,
  usePlatformExpenseActions,
  usePlatformExpenses,
  type PlatformExpense,
} from "@/lib/platform-expenses";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/expenses")({
  head: () => ({
    meta: [
      { title: "Expenses | LibraryPro" },
      { name: "description", content: "Super Admin business expenses." },
      { property: "og:title", content: "Expenses | LibraryPro" },
      { property: "og:description", content: "Super Admin business expenses." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  const { t, i18n } = useTranslation();
  const [ym, setYm] = useState(todayIST().slice(0, 7));
  const [category, setCategory] = useState<string>("all");
  const [editing, setEditing] = useState<PlatformExpense | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [toDelete, setToDelete] = useState<PlatformExpense | null>(null);
  const q = usePlatformExpenses();
  const act = usePlatformExpenseActions();
  const label = (c: string) => t(`pexp.cat.${platformCategoryKey(c)}`);

  const all = useMemo(() => q.data ?? [], [q.data]);
  const inMonth = useMemo(() => all.filter((r) => r.spent_on.startsWith(ym)), [all, ym]);
  const shown =
    category === "all"
      ? inMonth
      : inMonth.filter((r) => platformCategoryKey(r.category) === category);
  const total = all.reduce((s, r) => s + Number(r.amount), 0);
  const month = monthTotal(all, ym);
  const breakdown = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of inMonth) {
      const k = platformCategoryKey(r.category);
      m.set(k, (m.get(k) ?? 0) + Number(r.amount));
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inMonth]);

  if (q.error instanceof NeedsMigration) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">{t("menu.expenses")}</h1>
        <NeedsDbUpdate />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("menu.expenses")}</h1>
          <p className="text-muted-foreground text-sm">{t("pexp.subtitle")}</p>
        </div>
        <Button className="min-h-11 rounded-full" onClick={() => setAddOpen(true)}>
          <Plus strokeWidth={2} aria-hidden />
          {t("expenses.add")}
        </Button>
      </div>

      <MonthStepper value={ym} onChange={setYm} />

      <div className="grid grid-cols-2 gap-3">
        <div className="shadow-soft rounded-[20px] border border-rose-500/20 bg-rose-50/60 p-4 dark:bg-rose-500/5">
          <Receipt
            className="size-5 text-rose-600 dark:text-rose-400"
            strokeWidth={1.75}
            aria-hidden
          />
          <p className="mt-3 text-2xl leading-tight font-bold text-rose-600 dark:text-rose-400">
            {q.isLoading ? "…" : formatINR(month)}
          </p>
          <p className="text-muted-foreground text-xs">{t("pexp.month")}</p>
        </div>
        <div className="bg-card shadow-soft rounded-[20px] p-4">
          <Wallet className="size-5" strokeWidth={1.75} aria-hidden />
          <p className="mt-3 text-2xl leading-tight font-bold">
            {q.isLoading ? "…" : formatINR(total)}
          </p>
          <p className="text-muted-foreground text-xs">{t("pexp.allTime")}</p>
        </div>
      </div>

      {breakdown.length > 0 && (
        <section className="bg-card shadow-soft space-y-3 rounded-[20px] p-4">
          <h2 className="text-base font-bold">{t("expenses.breakdown")}</h2>
          {breakdown.map(([k, v]) => (
            <div key={k} className="space-y-1">
              <div className="flex justify-between text-sm">
                <span>{label(k)}</span>
                <span className="font-semibold">{formatINR(v)}</span>
              </div>
              <div className="bg-muted h-2 overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full bg-rose-500"
                  style={{ width: `${month > 0 ? Math.round((v / month) * 100) : 0}%` }}
                />
              </div>
            </div>
          ))}
        </section>
      )}

      <div className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {(["all", ...PLATFORM_EXPENSE_CATEGORIES] as const).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
            className={cn(
              "min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold whitespace-nowrap",
              category === c
                ? "bg-primary text-primary-foreground"
                : "bg-card border border-black/5 dark:border-white/10",
            )}
          >
            {c === "all" ? t("fees.all") : label(c)}
          </button>
        ))}
      </div>

      <section className="space-y-3">
        {q.isError && <p className="text-destructive text-sm">{t("expenses.loadError")}</p>}
        {q.isLoading &&
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-16 rounded-[20px]" />)}
        {!q.isLoading && shown.length === 0 && (
          <p className="bg-card shadow-soft text-muted-foreground rounded-[20px] px-6 py-10 text-center text-sm">
            {t("expenses.empty")}
          </p>
        )}
        {groupByDate(shown).map((g) => (
          <div key={g.date} className="space-y-2">
            <p className="text-muted-foreground px-1 text-xs font-semibold">
              {formatDate(g.date, i18n.language)}
            </p>
            <div className="bg-card shadow-soft divide-border divide-y rounded-[20px]">
              {g.rows.map((r) => (
                <div key={r.id} className="flex items-center gap-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{label(r.category)}</p>
                    {r.note && <p className="text-muted-foreground truncate text-xs">{r.note}</p>}
                  </div>
                  <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-semibold">
                    {t(`fees.${r.mode}`)}
                  </span>
                  <p className="font-bold text-rose-600 dark:text-rose-400">
                    −{formatINR(Number(r.amount))}
                  </p>
                  <button
                    type="button"
                    aria-label={t("expenses.edit")}
                    onClick={() => setEditing(r)}
                    className="text-muted-foreground hover:text-foreground flex size-10 items-center justify-center rounded-full"
                  >
                    <Pencil className="size-4" strokeWidth={1.75} aria-hidden />
                  </button>
                  <button
                    type="button"
                    aria-label={t("expenses.delete")}
                    onClick={() => setToDelete(r)}
                    className="text-muted-foreground hover:text-destructive flex size-10 items-center justify-center rounded-full"
                  >
                    <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </section>

      <ExpenseFormDialog
        open={addOpen || !!editing}
        onOpenChange={(o) => {
          if (!o) {
            setAddOpen(false);
            setEditing(null);
          }
        }}
        title={editing ? t("expenses.edit") : t("expenses.add")}
        categories={PLATFORM_EXPENSE_CATEGORIES}
        labelFor={label}
        initial={editing}
        onSave={async (v) => {
          const ok = await act.save(v, editing?.id);
          if (!ok) return t("fees.err.FAILED");
          toast.success(t("expenses.saved"));
          return null;
        }}
      />
      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent className="rounded-[20px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("expenses.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete &&
                t("expenses.deleteHelp", {
                  amount: formatINR(Number(toDelete.amount)),
                  category: label(toDelete.category),
                })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 rounded-full">
              {t("students.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground min-h-11 rounded-full"
              onClick={async () => {
                if (!toDelete) return;
                const ok = await act.remove(toDelete.id);
                if (ok) toast.success(t("expenses.deleted"));
                else toast.error(t("fees.err.FAILED"));
                setToDelete(null);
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
