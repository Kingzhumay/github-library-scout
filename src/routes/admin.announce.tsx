import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Megaphone, Pin, Plus, Trash2 } from "lucide-react";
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
import { todayIST } from "@/lib/admin-data";
import {
  ANNOUNCEMENT_TARGETS,
  expiryEndOfDayIST,
  formatDateTimeIST,
  sortAnnouncements,
  type AnnouncementTarget,
} from "@/lib/income-helpers";
import { useAllAnnouncements } from "@/lib/income-queries";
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
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const rows = sortAnnouncements(list.data ?? []);
  const now = new Date().toISOString();

  const remove = async (id: string, title: string) => {
    if (!window.confirm(t("announce.deleteConfirm", { title }))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDeleting(id);
    const { error } = await supabase.from("announcements").delete().eq("id", id);
    setDeleting(null);
    if (error) return void toast.error(t("announce.saveFailed"));
    await queryClient.invalidateQueries({ queryKey: ["announcements"] });
    toast(t("announce.deleted"));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.announce")}</h1>
          <p className="text-muted-foreground mt-2 text-sm">{t("announce.subtitle")}</p>
        </div>
        <Button
          onClick={() => setOpen(true)}
          className="bg-brand-gradient text-brand-foreground shadow-glow min-h-11 rounded-full px-5"
        >
          <Plus strokeWidth={1.75} aria-hidden />
          {t("announce.new")}
        </Button>
      </div>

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
            return (
              <li key={a.id} className="bg-card shadow-soft rounded-[20px] p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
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
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive size-11 shrink-0 rounded-full"
                    disabled={deleting === a.id}
                    onClick={() => remove(a.id, a.title)}
                    aria-label={t("announce.delete")}
                  >
                    {deleting === a.id ? (
                      <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
                    ) : (
                      <Trash2 strokeWidth={1.75} aria-hidden />
                    )}
                  </Button>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <span className="bg-muted rounded-full px-2.5 py-1 font-semibold">
                    {t(`announce.target.${a.target}`)}
                  </span>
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
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <NewAnnouncementDialog open={open} onOpenChange={setOpen} />
    </div>
  );
}

function NewAnnouncementDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [target, setTarget] = useState<AnnouncementTarget>("all");
  const [pinned, setPinned] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setMessage("");
    setTarget("all");
    setPinned(false);
    setExpiry("");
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
    const { error: err } = await supabase.from("announcements").insert({
      title: title.trim(),
      message: message.trim(),
      target,
      pinned,
      expires_at: expiryEndOfDayIST(expiry),
    });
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
    </Dialog>
  );
}
