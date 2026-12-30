import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgePercent, Database, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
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
import { addDays, formatDate, todayIST } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { OfferPrices } from "@/components/admin/OfferPrices";
import { FestivalChip, FestivalDoodle } from "@/components/admin/FestivalDoodle";
import {
  OFFER_FIELDS,
  isMissingOffers,
  maxUsesTooLow,
  offerInput,
  offerStatus,
  sortOffers,
  type OfferRow,
  type OfferStatus,
} from "@/lib/offer-helpers";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/admin/offers")({
  head: () => ({
    meta: [
      { title: "Offers | LibraryPro" },
      { name: "description", content: "Subscription discounts offered to library owners." },
      { property: "og:title", content: "Offers | LibraryPro" },
      { property: "og:description", content: "Subscription discounts offered to library owners." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type PlanOption = { id: string; name: string; active: boolean; price: number | string };
type OffersResult = { ready: boolean; rows: OfferRow[] };

const STATUS_STYLE: Record<OfferStatus, string> = {
  running: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
  scheduled: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  usedUp: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  ended: "bg-muted text-muted-foreground",
  off: "bg-muted text-muted-foreground",
};

function Page() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<OfferRow | "new" | null>(null);
  const [toDelete, setToDelete] = useState<OfferRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const today = todayIST();

  const offers = useQuery({
    queryKey: ["offers", "all"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OffersResult> => {
      const supabase = getSupabase();
      if (!supabase) return { ready: false, rows: [] };
      const { data, error } = await supabase
        .from("offers")
        .select(OFFER_FIELDS)
        .order("start_date", { ascending: false })
        .limit(200);
      if (error) {
        if (isMissingOffers(error)) return { ready: false, rows: [] };
        throw error;
      }
      return { ready: true, rows: (data ?? []) as OfferRow[] };
    },
  });

  const plans = useQuery({
    queryKey: ["plans", "options"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PlanOption[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("plans")
        .select("id, name, active, price")
        .order("price");
      if (error) throw error;
      return (data ?? []) as PlanOption[];
    },
  });

  const planName = useMemo(
    () => new Map((plans.data ?? []).map((p) => [p.id, p.name])),
    [plans.data],
  );
  const rows = useMemo(() => sortOffers(offers.data?.rows ?? [], today), [offers.data, today]);
  const ready = offers.data?.ready ?? false;

  const onDelete = async () => {
    if (!toDelete) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDeleting(true);
    const { error } = await supabase.from("offers").delete().eq("id", toDelete.id);
    setDeleting(false);
    if (error) return void toast.error(t("offers.deleteFailed"));
    await queryClient.invalidateQueries({ queryKey: ["offers"] });
    toast(t("offers.deleted"));
    setToDelete(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.offers")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t("offers.subtitle")}</p>
        </div>
        {ready && (
          <Button className="min-h-11 rounded-full" onClick={() => setEditing("new")}>
            <Plus strokeWidth={2} aria-hidden />
            {t("offers.new")}
          </Button>
        )}
      </div>

      {offers.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-48 rounded-lg" />
          ))}
        </div>
      ) : offers.isError ? (
        <div className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
          <p className="text-destructive text-sm">{t("offers.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => offers.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : !ready ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-14 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Database className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("offers.pendingTitle")}</h2>
          <p className="text-muted-foreground mt-2 max-w-md text-sm">{t("offers.pendingHelp")}</p>
          <code className="bg-muted mt-3 rounded-md px-2 py-1 text-xs break-all">
            20261225170000_offers_payment_requests.sql
          </code>
        </section>
      ) : rows.length === 0 ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <BadgePercent className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("offers.empty")}</h2>
          <p className="text-muted-foreground mt-2 max-w-sm text-sm">{t("offers.emptyHelp")}</p>
          <Button className="mt-5 min-h-11 rounded-full" onClick={() => setEditing("new")}>
            <Plus strokeWidth={2} aria-hidden />
            {t("offers.new")}
          </Button>
        </section>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((offer) => {
            const status = offerStatus(offer, today);
            const planIds = offer.plan_ids ?? [];
            return (
              <li
                key={offer.id}
                className="bg-card shadow-soft relative isolate flex flex-col gap-3 overflow-hidden rounded-lg p-5 pt-6"
              >
                <FestivalDoodle name={offer.name} startDate={offer.start_date} />
                <div className="relative flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-semibold break-words">{offer.name}</h2>
                    <FestivalChip name={offer.name} startDate={offer.start_date} />
                  </div>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                      STATUS_STYLE[status],
                    )}
                  >
                    {t(`offers.status.${status}`)}
                  </span>
                </div>
                <p className="text-2xl font-bold tracking-tight">
                  {offer.kind === "percent"
                    ? t("offers.percentOff", { value: Number(offer.value) })
                    : t("offers.flatOff", { amount: formatINR(Number(offer.value)) })}
                </p>
                <OfferPrices
                  kind={offer.kind}
                  value={Number(offer.value)}
                  plans={plans.data ?? []}
                  planIds={planIds}
                />
                <dl className="grid gap-1.5 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t("offers.plans")}</dt>
                    <dd className="text-right font-medium">
                      {planIds.length === 0
                        ? t("offers.allPlans")
                        : planIds.map((id) => planName.get(id) ?? "—").join(", ")}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t("offers.dates")}</dt>
                    <dd className="text-right font-medium">
                      {formatDate(offer.start_date, i18n.language)} –{" "}
                      {formatDate(offer.end_date, i18n.language)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">{t("offers.uses")}</dt>
                    <dd className="text-right font-medium">
                      {offer.max_uses == null
                        ? t("offers.usedUnlimited", { used: offer.used_count })
                        : t("offers.usedOf", { used: offer.used_count, max: offer.max_uses })}
                    </dd>
                  </div>
                </dl>
                <div className="mt-auto flex gap-2 pt-2">
                  <Button
                    variant="outline"
                    className="min-h-11 flex-1 rounded-full"
                    onClick={() => setEditing(offer)}
                  >
                    <Pencil strokeWidth={1.75} aria-hidden />
                    {t("offers.edit")}
                  </Button>
                  <Button
                    variant="outline"
                    className="text-destructive min-h-11 rounded-full"
                    aria-label={t("offers.delete")}
                    onClick={() => setToDelete(offer)}
                  >
                    <Trash2 strokeWidth={1.75} aria-hidden />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <OfferDialog
        offer={editing}
        plans={plans.data ?? []}
        today={today}
        onClose={() => setEditing(null)}
      />

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && !deleting && setToDelete(null)}>
        <AlertDialogContent className="rounded-[20px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("offers.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && t("offers.deleteHelp", { name: toDelete.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 rounded-full" disabled={deleting}>
              {t("libraries.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground min-h-11 rounded-full"
              disabled={deleting}
              onClick={(e) => {
                e.preventDefault();
                void onDelete();
              }}
            >
              {deleting && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("offers.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type Form = {
  name: string;
  kind: "percent" | "flat";
  value: string;
  plan_ids: string[];
  start_date: string;
  end_date: string;
  max_uses: string;
  active: boolean;
};

function OfferDialog({
  offer,
  plans,
  today,
  onClose,
}: {
  offer: OfferRow | "new" | null;
  plans: PlanOption[];
  today: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const existing = offer && offer !== "new" ? offer : null;

  useEffect(() => {
    if (!offer) return;
    setError(null);
    setForm(
      offer === "new"
        ? {
            name: "",
            kind: "percent",
            value: "",
            plan_ids: [],
            start_date: today,
            end_date: addDays(today, 6),
            max_uses: "",
            active: true,
          }
        : {
            name: offer.name,
            kind: offer.kind,
            value: String(Number(offer.value)),
            plan_ids: offer.plan_ids ?? [],
            start_date: offer.start_date,
            end_date: offer.end_date,
            max_uses: offer.max_uses == null ? "" : String(offer.max_uses),
            active: offer.active,
          },
    );
  }, [offer, today]);

  // Hidden plans are listed only when the offer already uses them.
  const planChoices = plans.filter((p) => p.active || form?.plan_ids.includes(p.id));
  const set = (patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f));

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const parsed = offerInput.safeParse(form);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]?.message;
      return setError(
        issue === "end_before_start"
          ? t("offers.errEndBeforeStart")
          : issue === "percent_over_100"
            ? t("offers.errPercent")
            : t("offers.invalid"),
      );
    }
    if (existing && maxUsesTooLow(parsed.data.max_uses, existing.used_count))
      return setError(t("offers.errMaxUses", { used: existing.used_count }));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    try {
      setError(null);
      const { error: err } = existing
        ? await supabase.from("offers").update(parsed.data).eq("id", existing.id)
        : await supabase.from("offers").insert(parsed.data);
      setBusy(false);
      if (err) return setError(t("libraries.saveFailed"));
      await queryClient.invalidateQueries({ queryKey: ["offers"] });
      toast(t("offers.saved"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!offer} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        closeLabel={t("libraries.close")}
        className="bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill"
      >
        {form && (
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{existing ? t("offers.editTitle") : t("offers.newTitle")}</DialogTitle>
              <DialogDescription>{t("offers.formHelp")}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <label htmlFor="offer-name" className="text-sm font-medium">
                {t("offers.name")}
              </label>
              <Input
                id="offer-name"
                maxLength={80}
                placeholder={t("offers.namePlaceholder")}
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                className="min-h-11 rounded-xl"
              />
            </div>
            <div className="grid gap-2">
              <span className="text-sm font-medium">{t("offers.discount")}</span>
              <div className="flex gap-2">
                <div
                  role="radiogroup"
                  aria-label={t("offers.discount")}
                  className="bg-muted flex shrink-0 rounded-full p-1"
                >
                  {(["percent", "flat"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={form.kind === k}
                      onClick={() => set({ kind: k })}
                      className={cn(
                        "min-h-9 min-w-12 rounded-full px-3 text-sm font-semibold transition-colors",
                        form.kind === k ? "bg-card shadow-soft" : "text-muted-foreground",
                      )}
                    >
                      {k === "percent" ? "%" : "₹"}
                    </button>
                  ))}
                </div>
                <Input
                  id="offer-value"
                  aria-label={t("offers.discount")}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={form.kind === "percent" ? 100 : undefined}
                  step="0.01"
                  placeholder={form.kind === "percent" ? "10" : "100"}
                  value={form.value}
                  onChange={(e) => set({ value: e.target.value })}
                  className="min-h-11 rounded-xl"
                />
              </div>
            </div>
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-sm font-medium">{t("offers.plans")}</legend>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type="checkbox"
                  className="size-5 accent-current"
                  checked={form.plan_ids.length === 0}
                  onChange={() => set({ plan_ids: [] })}
                />
                {t("offers.allPlans")}
              </label>
              {planChoices.map((p) => (
                <label key={p.id} className="flex min-h-11 items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 accent-current"
                    checked={form.plan_ids.includes(p.id)}
                    onChange={(e) =>
                      set({
                        plan_ids: e.target.checked
                          ? [...form.plan_ids, p.id]
                          : form.plan_ids.filter((id) => id !== p.id),
                      })
                    }
                  />
                  {p.name}
                  {!p.active && (
                    <span className="text-muted-foreground text-xs">({t("plans.inactive")})</span>
                  )}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-2">
              <p className="text-sm font-medium">{t("x26.offerPrice.preview")}</p>
              <OfferPrices
                kind={form.kind}
                value={Number(form.value)}
                plans={planChoices}
                planIds={form.plan_ids}
              />
              {!(Number(form.value) > 0) && (
                <p className="text-muted-foreground text-xs">{t("x26.offerPrice.enter")}</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid min-w-0 gap-2">
                <label htmlFor="offer-start" className="text-sm font-medium">
                  {t("offers.start")}
                </label>
                <Input
                  id="offer-start"
                  type="date"
                  value={form.start_date}
                  onChange={(e) => set({ start_date: e.target.value })}
                  className="min-h-11 rounded-xl"
                />
              </div>
              <div className="grid min-w-0 gap-2">
                <label htmlFor="offer-end" className="text-sm font-medium">
                  {t("offers.end")}
                </label>
                <Input
                  id="offer-end"
                  type="date"
                  min={form.start_date || undefined}
                  value={form.end_date}
                  onChange={(e) => set({ end_date: e.target.value })}
                  className="min-h-11 rounded-xl"
                />
              </div>
            </div>
            <div className="grid gap-2">
              <label htmlFor="offer-max" className="text-sm font-medium">
                {t("offers.maxUses")}
              </label>
              <Input
                id="offer-max"
                type="number"
                inputMode="numeric"
                min={1}
                step="1"
                placeholder={t("offers.maxUsesPlaceholder")}
                value={form.max_uses}
                onChange={(e) => set({ max_uses: e.target.value })}
                className="min-h-11 rounded-xl"
              />
              {existing && (
                <p className="text-muted-foreground text-xs">
                  {t("offers.usedSoFar", { used: existing.used_count })}
                </p>
              )}
            </div>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                className="size-5 accent-current"
                checked={form.active}
                onChange={(e) => set({ active: e.target.checked })}
              />
              {t("offers.activeLabel")}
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
                {t("offers.save")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
