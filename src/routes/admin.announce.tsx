import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, Loader2, Megaphone, Pencil, Pin, Plus, Rocket, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, selectClass } from "@/components/owner/BookingDialogs";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { formatDate, todayIST } from "@/lib/admin-data";
import {
  ANNOUNCEMENT_TARGETS,
  expiryEndOfDayIST,
  formatDateTimeIST,
  sortAnnouncements,
  type AnnouncementTarget,
} from "@/lib/income-helpers";
import {
  noBannerColumn,
  noUpdateColumns,
  useAllAnnouncements,
  type AnnouncementRow,
} from "@/lib/income-queries";
import {
  RELEASES,
  groupHighlights,
  parseHighlights,
  pendingReleases,
  summaryFromMessage,
  type Highlight,
} from "@/lib/release-notes";
import {
  PlanTargetPicker,
  planTargetLabel,
  usePlanChips,
} from "@/components/admin/PlanTargetPicker";
import { UpdateDialog, type UpdateSource } from "@/components/admin/UpdateDialog";
import { HIGHLIGHT_TONE, UpdateCard } from "@/components/layout/UpdateCard";
import { AnnouncementBanner } from "@/components/layout/AnnouncementBanner";
import { BANNERS, isBanner, type BannerStyle } from "@/lib/banner-styles";
import { getSupabase } from "@/lib/supabase";

export const Route = createFileRoute("/admin/announce")({
  head: () => ({
    meta: [
      { title: "Announce | LibraryPro" },
      { name: "description", content: "Send announcements to library owners." },
      { property: "og:title", content: "Announce | LibraryPro" },
      { property: "og:description", content: "Send announcements to library owners." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const list = useAllAnnouncements();
  const plans = usePlanChips();
  const [open, setOpen] = useState(false);
  const [update, setUpdate] = useState<UpdateSource | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const all = list.data?.rows ?? [];
  const updatesReady = list.data?.updatesReady ?? false;
  const rows = sortAnnouncements(all.filter((a) => !a.status || a.status === "published"));
  const drafts = all.filter((a) => a.status === "draft");
  const skipped = all.filter((a) => a.status === "skipped");
  const pending = updatesReady
    ? pendingReleases(
        RELEASES,
        all.map((a) => a.release_id).filter((x): x is string => !!x),
      )
    : [];
  const waiting = pending.length + drafts.length;
  const now = new Date().toISOString();

  const remove = async (id: string, title: string, confirmText?: string) => {
    if (!window.confirm(confirmText ?? t("announce.deleteConfirm", { title }))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDeleting(id);
    const { error } = await supabase.from("announcements").delete().eq("id", id);
    setDeleting(null);
    if (error) return void toast.error(t("announce.saveFailed"));
    await queryClient.invalidateQueries({ queryKey: ["announcements"] });
    toast(t("announce.deleted"));
  };

  const targetChips = (a: AnnouncementRow) => (
    <>
      <span className="bg-muted rounded-full px-2.5 py-1 font-semibold">
        {t(`announce.target.${a.target}`)}
      </span>
      <span className="rounded-full bg-violet-100 px-2.5 py-1 font-semibold text-violet-800 dark:bg-violet-500/15 dark:text-violet-300">
        {planTargetLabel(a.plan_ids, plans.data, t("upd.allPlans"))}
      </span>
    </>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.announce")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t("announce.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={!updatesReady}
            onClick={() => setUpdate({ kind: "blank" })}
            className="min-h-11 rounded-full px-4"
          >
            <Rocket strokeWidth={1.75} aria-hidden />
            {t("upd.write")}
          </Button>
          <Button
            onClick={() => setOpen(true)}
            className="bg-brand-gradient text-brand-foreground shadow-glow min-h-11 rounded-full px-5"
          >
            <Plus strokeWidth={1.75} aria-hidden />
            {t("announce.new")}
          </Button>
        </div>
      </div>

      {list.data && !updatesReady && (
        <div className="rounded-[20px] border border-amber-500/40 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="font-semibold">{t("upd.dbTitle")}</p>
          <p className="mt-1">{t("upd.dbHelp")}</p>
        </div>
      )}

      {waiting > 0 && (
        <section className="space-y-3 rounded-[24px] border-2 border-dashed border-violet-500/40 bg-violet-50/60 p-4 dark:bg-violet-500/5">
          <div className="flex items-center gap-2">
            <Rocket
              className="size-5 text-violet-600 dark:text-violet-300"
              strokeWidth={1.75}
              aria-hidden
            />
            <h2 className="font-bold">{t("upd.waitingTitle", { count: waiting })}</h2>
          </div>
          <p className="text-muted-foreground text-sm">{t("upd.waitingHelp")}</p>
          <ul className="space-y-2">
            {pending.map((r) => (
              <WaitingRow
                key={r.id}
                title={r.title}
                meta={`${formatDate(r.date, i18n.language)} · ${t("upd.fromApp")}`}
                highlights={r.highlights}
                onReview={() => setUpdate({ kind: "release", release: r })}
              />
            ))}
            {drafts.map((d) => (
              <WaitingRow
                key={d.id}
                title={d.title}
                meta={`${t("upd.draft")} · ${formatDateTimeIST(d.created_at, i18n.language)}`}
                highlights={parseHighlights(d.highlights)}
                onReview={() => setUpdate({ kind: "row", row: d })}
              />
            ))}
          </ul>
        </section>
      )}

      {list.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-[20px]" />
          ))}
        </div>
      ) : list.isError ? (
        <div className="bg-card shadow-soft rounded-[20px] px-6 py-8 text-center">
          <p className="text-destructive text-sm">{t("announce.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => list.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-[20px] px-6 py-16 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Megaphone className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("announce.empty")}</h2>
          <p className="text-muted-foreground mt-2 max-w-sm text-sm">{t("announce.emptyHelp")}</p>
        </section>
      ) : (
        <ul className="space-y-3">
          {rows.map((a) => {
            const expired = !!a.expires_at && a.expires_at <= now;
            const isUpdate = a.kind === "update";
            const hl = isUpdate ? parseHighlights(a.highlights) : [];
            return (
              <li key={a.id} className={cn(!isUpdate && "bg-card shadow-soft rounded-[20px] p-5")}>
                {isUpdate ? (
                  <UpdateCard
                    title={a.title}
                    summary={summaryFromMessage(a.message, hl)}
                    highlights={hl}
                    pinned={a.pinned}
                  />
                ) : (
                  <>
                    {isBanner(a.banner) && (
                      <div className="mb-3">
                        <AnnouncementBanner style={a.banner} title={a.title} />
                      </div>
                    )}
                    <h2 className="flex items-center gap-2 font-semibold">
                      {a.pinned && (
                        <Pin
                          className="text-primary size-4 shrink-0"
                          strokeWidth={1.75}
                          aria-label={t("announce.pinned")}
                        />
                      )}
                      <span className="truncate">{a.title}</span>
                    </h2>
                    <p className="text-muted-foreground mt-1 line-clamp-3 text-sm whitespace-pre-line">
                      {a.message}
                    </p>
                  </>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {targetChips(a)}
                  {a.pinned && (
                    <span className="bg-primary text-primary-foreground rounded-full px-2.5 py-1 font-semibold">
                      {t("announce.pinned")}
                    </span>
                  )}
                  {expired && (
                    <span className="bg-destructive/10 text-destructive rounded-full px-2.5 py-1 font-semibold">
                      {t("announce.expired")}
                    </span>
                  )}
                  <span className="text-muted-foreground">
                    {t("announce.sent", { date: formatDateTimeIST(a.created_at, i18n.language) })}
                  </span>
                  {a.expires_at && !expired && (
                    <span className="text-muted-foreground">
                      ·{" "}
                      {t("announce.until", {
                        date: formatDateTimeIST(a.expires_at, i18n.language),
                      })}
                    </span>
                  )}
                  <span className="ml-auto flex gap-1">
                    {isUpdate && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 rounded-full"
                        onClick={() => setUpdate({ kind: "row", row: a })}
                        aria-label={t("upd.editTitle")}
                      >
                        <Pencil strokeWidth={1.75} aria-hidden />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive size-11 shrink-0 rounded-full"
                      disabled={deleting === a.id}
                      onClick={() =>
                        remove(
                          a.id,
                          a.title,
                          a.release_id ? t("upd.deleteConfirm", { title: a.title }) : undefined,
                        )
                      }
                      aria-label={t("announce.delete")}
                    >
                      {deleting === a.id ? (
                        <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
                      ) : (
                        <Trash2 strokeWidth={1.75} aria-hidden />
                      )}
                    </Button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {skipped.length > 0 && (
        <details className="bg-card shadow-soft rounded-[20px] p-4 text-sm">
          <summary className="cursor-pointer font-semibold">
            {t("upd.skippedList", { count: skipped.length })}
          </summary>
          <ul className="mt-3 space-y-2">
            {skipped.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate">{s.title}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={deleting === s.id}
                  className="min-h-10 shrink-0 rounded-full"
                  onClick={() => remove(s.id, s.title, t("upd.bringBackConfirm"))}
                >
                  {t("upd.bringBack")}
                </Button>
              </li>
            ))}
          </ul>
        </details>
      )}

      <NewAnnouncementDialog open={open} onOpenChange={setOpen} updatesReady={updatesReady} />
      <UpdateDialog source={update} onClose={() => setUpdate(null)} updatesReady={updatesReady} />
    </div>
  );
}

function WaitingRow({
  title,
  meta,
  highlights,
  onReview,
}: {
  title: string;
  meta: string;
  highlights: Highlight[];
  onReview: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li className="bg-card shadow-soft flex flex-wrap items-center gap-3 rounded-2xl p-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{title}</p>
        <p className="text-muted-foreground text-xs">{meta}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {groupHighlights(highlights).map((g) => (
            <span
              key={g.type}
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-bold",
                HIGHLIGHT_TONE[g.type].chip,
              )}
            >
              {t(`upd.type.${g.type}`)} · {g.items.length}
            </span>
          ))}
        </div>
      </div>
      <Button onClick={onReview} className="min-h-11 shrink-0 rounded-full">
        <Eye strokeWidth={1.75} aria-hidden />
        {t("upd.review")}
      </Button>
    </li>
  );
}

function NewAnnouncementDialog({
  open,
  onOpenChange,
  updatesReady,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  updatesReady: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [target, setTarget] = useState<AnnouncementTarget>("all");
  const [pinned, setPinned] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [banner, setBanner] = useState<BannerStyle | null>(null);
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setMessage("");
    setTarget("all");
    setPinned(false);
    setExpiry("");
    setBanner(null);
    setPlanIds([]);
    setError(null);
  }, [open]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return setError(t("announce.errTitle"));
    if (message.trim().length < 2) return setError(t("announce.errMessage"));
    if (expiry && expiry < todayIST()) return setError(t("announce.errExpiry"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("announce.saveFailed"));
    setBusy(true);
    setError(null);
    const row = {
      title: title.trim(),
      message: message.trim(),
      target,
      pinned,
      expires_at: expiryEndOfDayIST(expiry),
    };
    // Plan choice only exists after the 27 Dec updates migration; never silently widen it.
    if (planIds.length > 0 && !updatesReady) {
      setBusy(false);
      return setError(t("upd.needsDb"));
    }
    const full = {
      ...row,
      ...(banner ? { banner } : {}),
      ...(planIds.length ? { plan_ids: planIds } : {}),
    };
    let { error: err } = await supabase.from("announcements").insert(full);
    if (planIds.length > 0 && noUpdateColumns(err)) {
      setBusy(false);
      return setError(t("upd.needsDb"));
    }
    // 27 Dec migration not run yet: send it as a plain card instead of failing.
    if (banner && noBannerColumn(err)) {
      ({ error: err } = await supabase.from("announcements").insert(row));
      if (!err) toast(t("sa27.banner.noColumn"));
    }
    setBusy(false);
    if (err) return setError(t("announce.saveFailed"));
    await queryClient.invalidateQueries({ queryKey: ["announcements"] });
    toast.success(t("announce.sentToast"));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("announce.new")}</DialogTitle>
          <DialogDescription>{t("announce.newHelp")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <Field id="ann-title" label={t("announce.title")}>
            <Input
              id="ann-title"
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </Field>
          <Field id="ann-message" label={t("announce.message")}>
            <Textarea
              id="ann-message"
              rows={5}
              maxLength={1000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="rounded-xl"
            />
          </Field>
          <Field id="ann-target" label={t("announce.audience")}>
            <select
              id="ann-target"
              className={selectClass}
              value={target}
              onChange={(e) => setTarget(e.target.value as AnnouncementTarget)}
            >
              {ANNOUNCEMENT_TARGETS.map((x) => (
                <option key={x} value={x}>
                  {t(`announce.target.${x}`)}
                </option>
              ))}
            </select>
          </Field>
          <PlanTargetPicker value={planIds} onChange={setPlanIds} disabled={!updatesReady} />
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t("sa27.banner.pick")}</legend>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBanner(null)}
                aria-pressed={banner === null}
                className={cn(
                  "bg-muted text-muted-foreground flex aspect-[3/1] items-center justify-center rounded-2xl text-xs font-semibold ring-2 ring-transparent",
                  banner === null && "ring-primary",
                )}
              >
                {t("sa27.banner.none")}
              </button>
              {BANNERS.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBanner(b)}
                  aria-pressed={banner === b}
                  aria-label={t(`sa27.banner.s.${b}`)}
                  className={cn(
                    "rounded-2xl ring-2 ring-transparent ring-offset-2 ring-offset-transparent",
                    banner === b && "ring-primary",
                  )}
                >
                  <AnnouncementBanner style={b} title={title || t(`sa27.banner.s.${b}`)} />
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={() => setPreview(true)}
            >
              <Eye strokeWidth={1.75} aria-hidden />
              {t("sa27.banner.preview")}
            </Button>
          </fieldset>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <label htmlFor="ann-pinned" className="text-sm font-medium">
              {t("announce.pinToTop")}
            </label>
            <Switch id="ann-pinned" checked={pinned} onCheckedChange={setPinned} />
          </div>
          <Field id="ann-expiry" label={t("announce.expiryOptional")}>
            <Input
              id="ann-expiry"
              type="date"
              min={todayIST()}
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </Field>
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
              onClick={() => onOpenChange(false)}
            >
              {t("libraries.cancel")}
            </Button>
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("announce.send")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <Dialog open={preview} onOpenChange={setPreview}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("sa27.banner.previewTitle")}</DialogTitle>
            <DialogDescription>{t("sa27.banner.previewHelp")}</DialogDescription>
          </DialogHeader>
          <article className="bg-card shadow-soft rounded-[20px] border p-4">
            {banner && (
              <div className="mb-3">
                <AnnouncementBanner style={banner} title={title} />
              </div>
            )}
            <h3 className="flex items-center gap-2 font-semibold">
              {pinned && <Pin className="text-primary size-4 shrink-0" aria-hidden />}
              <span className="min-w-0 flex-1">{title.trim() || t("announce.title")}</span>
              <span className="bg-destructive text-destructive-foreground rounded-full px-2 py-0.5 text-[10px] font-bold">
                {t("announce.new_badge")}
              </span>
            </h3>
            <p className="text-muted-foreground mt-1 text-sm whitespace-pre-line">
              {message.trim() || t("announce.message")}
            </p>
          </article>
          <Button className="min-h-11 rounded-full" onClick={() => setPreview(false)}>
            {t("sa27.banner.looksGood")}
          </Button>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}
