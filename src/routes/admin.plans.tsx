import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, Loader2, Pencil, Plus } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { planInput, type PlanRow } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";
import { PLAN_FEATURES, PlanFeatures } from "@/components/admin/PlanFeatures";
import { PlansComparison } from "@/components/admin/PlansComparison";
import { EstimateCalculatorDialog } from "@/components/admin/EstimateCalculatorDialog";
import type { CurrentUsageSnapshot } from "@/lib/estimate-calculator";
import { useSubscriptionOptions } from "@/lib/income-queries";
import { countLibrariesPerPlan } from "@/lib/plan-compare";
import { PricePreview } from "@/components/admin/PlanPricePreview";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/admin/plans")({
  head: () => ({
    meta: [
      { title: "Plans | LibraryPro" },
      { name: "description", content: "Plans, prices and limits offered to libraries." },
      { property: "og:title", content: "Plans | LibraryPro" },
      { property: "og:description", content: "Plans, prices and limits offered to libraries." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const inr = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;

function Page() {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<PlanRow | null>(null);
  const [creating, setCreating] = useState(false);

  const plans = useQuery({
    queryKey: ["plans", "all"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PlanRow[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("plans")
        .select("id, name, price, max_seats, max_branches, max_shifts, active, features")
        .order("price");
      if (error) throw error;
      return (data ?? []) as PlanRow[];
    },
  });

  // Step 3.1: library count per plan from the shared, cached Income list (same query key
  // as Income → Record subscription, 5 min staleTime), so no new kind of call.
  const options = useSubscriptionOptions(true);
  const counts = useMemo(
    () =>
      options.data && plans.data ? countLibrariesPerPlan(options.data.orgs, plans.data) : null,
    [options.data, plans.data],
  );

  // Today's numbers for the Quick comparison calculator: only what Settings → Free plan
  // usage already cached (same query key, never fetched from here), else saved/default values.
  const usage = useQuery<unknown>({ queryKey: ["platform-usage"], enabled: false });
  const liveSnapshot = useMemo<CurrentUsageSnapshot | undefined>(() => {
    const u = usage.data as { libraries?: unknown; students?: unknown; db_bytes?: unknown } | null;
    if (!u || typeof u !== "object") return undefined;
    return {
      libraries: Number(u.libraries) || 0,
      students: Number(u.students) || 0,
      databaseMB: (Number(u.db_bytes) || 0) / 1024 / 1024,
      r2StorageGB: 0,
    };
  }, [usage.data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.plans")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t("plans.subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {plans.data && plans.data.length > 0 ? (
            <EstimateCalculatorDialog
              liveSnapshot={liveSnapshot}
              profit={{ plans: plans.data, counts }}
            />
          ) : null}
          <Button
            onClick={() => setCreating(true)}
            className="bg-brand-gradient text-brand-foreground shadow-glow min-h-11 rounded-full px-5"
          >
            <Plus strokeWidth={1.75} aria-hidden />
            {t("sa27.plan.new")}
          </Button>
        </div>
      </div>
      {plans.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-56 rounded-lg" />
          ))}
        </div>
      ) : plans.isError ? (
        <div className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
          <p className="text-destructive text-sm">{t("plans.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => plans.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : (plans.data ?? []).length === 0 ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Layers className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("plans.empty")}</h2>
        </section>
      ) : (
        <>
          <PlansComparison plans={plans.data!} counts={counts} />
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {plans.data!.map((plan) => (
              <li key={plan.id} className="bg-card shadow-soft flex flex-col gap-4 rounded-lg p-5">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold">{plan.name}</h2>
                  {!plan.active && (
                    <span className="bg-muted text-muted-foreground rounded-full px-2.5 py-0.5 text-xs font-semibold">
                      {t("plans.inactive")}
                    </span>
                  )}
                </div>
                <p>
                  <span className="text-3xl font-bold tracking-tight">{inr(plan.price)}</span>
                  <span className="text-muted-foreground text-sm"> {t("plans.perMonth")}</span>
                </p>
                <dl className="grid grid-cols-3 gap-2 text-center">
                  {(
                    [
                      ["plans.seats", plan.max_seats],
                      ["plans.branches", plan.max_branches],
                      ["plans.shifts", plan.max_shifts],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="bg-muted rounded-xl px-2 py-3">
                      <dd className="text-lg font-semibold">{value}</dd>
                      <dt className="text-muted-foreground text-xs">{t(label)}</dt>
                    </div>
                  ))}
                </dl>
                <div>
                  <p className="mb-2 text-xs font-semibold tracking-wide uppercase">
                    {t("planFeatures.title")}
                  </p>
                  <PlanFeatures plan={plan} />
                </div>
                <Button
                  variant="outline"
                  className="mt-auto min-h-11 rounded-full"
                  onClick={() => setEditing(plan)}
                >
                  <Pencil strokeWidth={1.75} aria-hidden />
                  {t("plans.edit")}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <EditPlanDialog
        plan={creating ? NEW_PLAN : editing}
        libraryCount={editing && counts ? (counts.byPlan[editing.id] ?? 0) : 0}
        onClose={() => {
          setEditing(null);
          setCreating(false);
        }}
      />
    </div>
  );
}

/** Blank plan for the "New plan" button (id "" = insert instead of update). */
const NEW_PLAN: PlanRow = {
  id: "",
  name: "",
  price: 0,
  max_seats: 50,
  max_branches: 1,
  max_shifts: 4,
  active: true,
  features: {},
} as PlanRow;

const numberFields = [
  ["price", "plans.price"],
  ["max_seats", "plans.maxSeats"],
  ["max_branches", "plans.maxBranches"],
  ["max_shifts", "plans.maxShifts"],
] as const;

function EditPlanDialog({
  plan,
  libraryCount,
  onClose,
}: {
  plan: PlanRow | null;
  /** Libraries on this plan now (Step 3.1 count), default X for the preview. */
  libraryCount: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Record<string, string>>({});
  const [active, setActive] = useState(true);
  const [features, setFeatures] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewLibraries, setPreviewLibraries] = useState("0");

  useEffect(() => {
    if (!plan) return;
    setPreviewLibraries(String(libraryCount));
    setForm({
      name: plan.name,
      price: String(plan.price),
      max_seats: String(plan.max_seats),
      max_branches: String(plan.max_branches),
      max_shifts: String(plan.max_shifts),
    });
    setActive(plan.active);
    setFeatures(Object.fromEntries(PLAN_FEATURES.map((k) => [k, plan.features?.[k] === true])));
    setError(null);
    // Only reset when a different plan opens, not when the count refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!plan) return;
    const parsed = planInput.safeParse(form);
    if (!parsed.success) return setError(t("plans.invalid"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const row = { ...parsed.data, active, features: { ...(plan.features ?? {}), ...features } };
      const { error: err } = plan.id
        ? await supabase.from("plans").update(row).eq("id", plan.id)
        : await supabase.from("plans").insert(row);
      setBusy(false);
      if (err) return setError(t("libraries.saveFailed"));
      await queryClient.invalidateQueries({ queryKey: ["plans"] });
      void queryClient.invalidateQueries({ queryKey: ["libraries"] });
      toast(t(plan.id ? "plans.saved" : "sa27.plan.created"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!plan} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        closeLabel={t("libraries.close")}
        className="bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill"
      >
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t(plan?.id === "" ? "sa27.plan.new" : "plans.editTitle")}</DialogTitle>
            <DialogDescription>
              {t(plan?.id === "" ? "sa27.plan.newHelp" : "plans.editHelp")}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <label htmlFor="plan-name" className="text-sm font-medium">
              {t("plans.name")}
            </label>
            <Input
              id="plan-name"
              maxLength={60}
              value={form["name"] ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              className="min-h-11 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            {numberFields.map(([key, label]) => (
              <div key={key} className="grid gap-2">
                <label htmlFor={`plan-${key}`} className="text-sm font-medium">
                  {t(label)}
                </label>
                <Input
                  id={`plan-${key}`}
                  type="number"
                  inputMode={key === "price" ? "decimal" : "numeric"}
                  min={0}
                  max={key === "max_shifts" ? 4 : undefined}
                  step={key === "price" ? "0.01" : "1"}
                  value={form[key] ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  className="min-h-11 rounded-xl"
                />
              </div>
            ))}
          </div>
          <PricePreview
            oldPrice={plan?.id ? plan.price : null}
            newPrice={form["price"] ?? ""}
            libraries={previewLibraries}
            onLibrariesChange={setPreviewLibraries}
          />
          <fieldset className="grid gap-1">
            <legend className="mb-1 text-sm font-medium">{t("planFeatures.title")}</legend>
            {PLAN_FEATURES.map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-current"
                  checked={features[k] ?? false}
                  onChange={(e) => setFeatures((f) => ({ ...f, [k]: e.target.checked }))}
                />
                {t(`planFeatures.f.${k}`)}
              </label>
            ))}
          </fieldset>
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              className="size-5 accent-current"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            {t("plans.activeLabel")}
          </label>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={onClose}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t(plan?.id === "" ? "sa27.plan.create" : "plans.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
