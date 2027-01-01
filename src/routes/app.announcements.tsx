import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  BellRing,
  CalendarClock,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { useBranch } from "@/lib/branch-context";
import {
  continueLibraryAnnouncement,
  sendLibraryAnnouncement,
} from "@/lib/library-announcement.functions";
import { annSendErrorKey } from "@/lib/library-announcement-helpers";
import { formatDateTimeIST } from "@/lib/income-helpers";
import {
  LIB_ANN_EXPIRY_DAYS,
  LIB_ANN_MESSAGE_MAX,
  LIB_ANN_TITLE_MAX,
  expiryFor,
  isLibAnnExpired,
  isLibAnnPushPending,
  validateLibAnn,
  type LibAnnExpiry,
  type LibraryAnnouncement,
} from "@/lib/library-announcement-helpers";
import { libAnnKey, useLibraryAnnouncements } from "@/lib/library-announcement-queries";
import { setupErrorCode } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { showSaveError } from "@/lib/save-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/announcements")({
  head: () => ({
    meta: [
      { title: "Library announcements | LibraryPro" },
      { name: "description", content: "Write notices for your library's students." },
      { property: "og:title", content: "Library announcements | LibraryPro" },
      { property: "og:description", content: "Write notices for your library's students." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

/**
 * Step 7.4b — owner writes / edits / deletes notices for their own students.
 * Staff can read them. "Send" (7.4c) pushes it once to the library's students' phones.
 * 7.4d3: one request reaches max ~120 phones; while phones are waiting, this open screen asks
 * for the next part (a fresh request), one at a time, until done. Screen closed midway → the
 * rest go the next time the owner opens it.
 */
function Page() {
  const { t, i18n } = useTranslation();
  const { branch, isOwner, limits, viewAs, isLoading, isError } = useBranch();
  const orgId = branch?.org_id ?? null;
  const list = useLibraryAnnouncements(orgId);
  const qc = useQueryClient();
  const [editing, setEditing] = useState<LibraryAnnouncement | "new" | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const sendFn = useServerFn(sendLibraryAnnouncement);
  const nextFn = useServerFn(continueLibraryAnnouncement);
  const canEdit = isOwner && limits.on.announcements && !viewAs;
  /** Announcement whose remaining phones are going out now (one request at a time). */
  const [pumping, setPumping] = useState<string | null>(null);
  const [live, setLive] = useState<{ id: string; sent: number; total: number } | null>(null);
  const busy = useRef(false);
  /** Tried in this visit (done or failed): never asked again until the screen opens again. */
  const tried = useRef(new Set<string>());

  const pump = useCallback(
    async (id: string, sent: number, total: number) => {
      if (busy.current) return;
      busy.current = true;
      tried.current.add(id);
      setPumping(id);
      setLive({ id, sent, total });
      try {
        const session = (await getSupabase()?.auth.getSession())?.data.session;
        if (!session) throw new Error("LP_UNAUTHORIZED");
        // Max 200 parts ≈ 24,000 phones per visit (a guard, far above any library).
        for (let i = 0; i < 200; i++) {
          const r = await nextFn({ data: { accessToken: session.access_token, id } });
          sent += r.sent;
          total = r.total || total;
          setLive({ id, sent, total });
          if (!r.more) {
            toast.success(t("libAnn.restDone", { sent, total }));
            break;
          }
        }
      } catch (e) {
        const key = annSendErrorKey(e instanceof Error ? e.message : "");
        toast.error(t(`libAnn.sendErr.${key}`));
      } finally {
        busy.current = false;
        setPumping(null);
        await qc.invalidateQueries({ queryKey: libAnnKey(orgId) });
        setLive(null);
      }
    },
    [nextFn, orgId, qc, t],
  );

  // Screen opened with phones still waiting (closed midway last time) → send the rest.
  const rowsNow = list.data?.rows;
  useEffect(() => {
    if (!canEdit || busy.current || !rowsNow) return;
    const a = rowsNow.find(
      (r) => isLibAnnPushPending(r) && !isLibAnnExpired(r) && !tried.current.has(r.id),
    );
    if (a) void pump(a.id, a.push_sent, a.push_total ?? 0);
  }, [canEdit, rowsNow, pump]);

  if (isLoading || (orgId && list.isLoading)) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-20 rounded-[20px]" />
        <Skeleton className="h-32 rounded-[20px]" />
      </div>
    );
  }
  if (isError || !branch || list.isError) {
    return (
      <p className="bg-card shadow-soft text-destructive rounded-[20px] p-5 text-sm" role="alert">
        {t("libAnn.loadError")}
      </p>
    );
  }

  const ready = list.data?.ready ?? false;
  const rows = list.data?.rows ?? [];

  const remove = async (a: LibraryAnnouncement) => {
    if (!window.confirm(t("libAnn.deleteConfirm", { title: a.title }))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setDeleting(a.id);
    try {
      const { error } = await supabase.from("library_announcements").delete().eq("id", a.id);
      if (error) {
        toast.error(t(`setup.err.${setupErrorCode(error)}`));
        return;
      }
      await qc.invalidateQueries({ queryKey: libAnnKey(orgId) });
      toast(t("libAnn.deleted"));
    } catch (err) {
      showSaveError(err, () => void remove(a));
    } finally {
      setDeleting(null);
    }
  };

  const send = async (a: LibraryAnnouncement) => {
    if (!window.confirm(t("libAnn.sendConfirm", { title: a.title }))) return;
    setSending(a.id);
    try {
      const session = (await getSupabase()?.auth.getSession())?.data.session;
      if (!session) throw new Error("LP_UNAUTHORIZED");
      const r = await sendFn({ data: { accessToken: session.access_token, id: a.id } });
      if (r.more) {
        // Big library: part 1 went, the rest go in fresh requests from this screen.
        tried.current.add(a.id);
        toast(t("libAnn.sendingRest"));
        setSending(null);
        void pump(a.id, r.sent, r.total);
        return;
      }
      await qc.invalidateQueries({ queryKey: libAnnKey(orgId) });
      toast.success(t("libAnn.sentResult", { count: r.sent }));
      if (r.skipped) {
        toast(t("libAnn.sentSkipped", { count: r.skipped }));
        if (r.needsSql) toast(t("libAnn.needsSqlPush"));
      }
    } catch (e) {
      const key = annSendErrorKey(e instanceof Error ? e.message : "");
      toast.error(t(`libAnn.sendErr.${key}`));
      if (key === "alreadySent") await qc.invalidateQueries({ queryKey: libAnnKey(orgId) });
    } finally {
      setSending(null);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("libAnn.title")}</h1>
          <p className="text-muted-foreground text-sm">{t("libAnn.subtitle")}</p>
        </div>
        {canEdit && ready && (
          <Button onClick={() => setEditing("new")} className="shrink-0">
            <Plus className="size-4" aria-hidden />
            {t("libAnn.add")}
          </Button>
        )}
      </header>

      {!ready ? (
        <section className="bg-card shadow-soft rounded-[20px] p-5 text-sm" role="status">
          <p className="font-semibold">{t("dbUpdate.title")}</p>
          <p className="text-muted-foreground mt-2">{t("libAnn.needsSql")}</p>
        </section>
      ) : (
        <>
          {!isOwner && (
            <p className="bg-muted rounded-xl px-4 py-3 text-sm">{t("libAnn.ownerOnly")}</p>
          )}
          <p className="bg-muted text-muted-foreground rounded-xl px-4 py-3 text-xs">
            {t("libAnn.pushHelp")}
          </p>
          {rows.length === 0 ? (
            <section className="bg-card shadow-soft rounded-[20px] p-6 text-center">
              <Megaphone
                className="text-muted-foreground mx-auto size-8"
                strokeWidth={1.5}
                aria-hidden
              />
              <p className="mt-2 font-semibold">{t("libAnn.empty")}</p>
              <p className="text-muted-foreground text-sm">{t("libAnn.emptyHelp")}</p>
            </section>
          ) : (
            <ul className="space-y-3">
              {rows.map((a) => {
                const expired = isLibAnnExpired(a);
                return (
                  <li
                    key={a.id}
                    className={cn(
                      "bg-card shadow-soft rounded-[20px] p-4",
                      expired && "opacity-70",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold break-words">{a.title}</p>
                        <p className="text-muted-foreground text-xs">
                          {formatDateTimeIST(a.created_at, i18n.language)}
                          {a.source === "auto" ? ` · ${t("libAnn.auto")}` : ""}
                        </p>
                      </div>
                      {canEdit && a.source === "owner" && (
                        <div className="flex shrink-0 gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t("libAnn.edit")}
                            onClick={() => setEditing(a)}
                          >
                            <Pencil className="size-4" aria-hidden />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={t("libAnn.delete")}
                            disabled={deleting === a.id}
                            onClick={() => void remove(a)}
                          >
                            {deleting === a.id ? (
                              <Loader2 className="size-4 animate-spin" aria-hidden />
                            ) : (
                              <Trash2 className="size-4" aria-hidden />
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                    <p className="mt-2 text-sm whitespace-pre-wrap break-words">{a.message}</p>
                    {a.pushed_at ? (
                      <SentLine
                        a={a}
                        live={live?.id === a.id ? live : null}
                        active={pumping === a.id}
                        lang={i18n.language}
                      />
                    ) : (
                      canEdit &&
                      !expired && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-3"
                          disabled={sending === a.id}
                          onClick={() => void send(a)}
                        >
                          {sending === a.id ? (
                            <Loader2 className="size-4 animate-spin" aria-hidden />
                          ) : (
                            <Send className="size-4" aria-hidden />
                          )}
                          {t("libAnn.send")}
                        </Button>
                      )
                    )}
                    <p
                      className={cn(
                        "mt-2 flex items-center gap-1 text-xs",
                        expired ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      <CalendarClock className="size-3.5" aria-hidden />
                      {a.expires_at
                        ? expired
                          ? t("libAnn.expired")
                          : t("libAnn.until", {
                              when: formatDateTimeIST(a.expires_at, i18n.language),
                            })
                        : t("libAnn.noEnd")}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {editing && orgId && (
        <AnnouncementDialog
          orgId={orgId}
          editing={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** "Sent … · X / Y phones", or live progress while the rest are going out (7.4d3). */
function SentLine({
  a,
  live,
  active,
  lang,
}: {
  a: LibraryAnnouncement;
  live: { sent: number; total: number } | null;
  active: boolean;
  lang: string;
}) {
  const { t } = useTranslation();
  const sent = live?.sent ?? a.push_sent;
  const total = live?.total ?? a.push_total ?? 0;
  const pending = active || (isLibAnnPushPending(a) && !isLibAnnExpired(a));
  const text = active
    ? t("libAnn.progress", { sent, total })
    : pending
      ? t("libAnn.pendingWaiting", { sent, total })
      : total > 0
        ? t("libAnn.sentInfoOf", { when: formatDateTimeIST(a.pushed_at!, lang), sent, total })
        : t("libAnn.sentInfo", { when: formatDateTimeIST(a.pushed_at!, lang), count: sent });
  return (
    <p
      className="text-muted-foreground mt-2 flex items-center gap-1 text-xs"
      role={active ? "status" : undefined}
      aria-live={active ? "polite" : undefined}
    >
      {active ? (
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
      ) : (
        <BellRing className="size-3.5" aria-hidden />
      )}
      {text}
    </p>
  );
}

/** Days left until `expires_at`, rounded to the nearest choice (edit form start value). */
function closestExpiry(expiresAt: string | null): LibAnnExpiry {
  if (!expiresAt) return 0;
  const days = (Date.parse(expiresAt) - Date.now()) / 86_400_000;
  if (!Number.isFinite(days) || days <= 0) return 1;
  let best: LibAnnExpiry = 1;
  for (const d of LIB_ANN_EXPIRY_DAYS)
    if (d && Math.abs(d - days) < Math.abs(best - days)) best = d;
  return best;
}

function AnnouncementDialog({
  orgId,
  editing,
  onClose,
}: {
  orgId: string;
  editing: LibraryAnnouncement | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [message, setMessage] = useState(editing?.message ?? "");
  const [days, setDays] = useState<LibAnnExpiry>(closestExpiry(editing?.expires_at ?? null));
  const [keepEnd, setKeepEnd] = useState(!!editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setError(null), [title, message]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const invalid = validateLibAnn(title, message);
    if (invalid) return setError(t(`libAnn.invalid.${invalid}`));
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy(true);
    try {
      const row = {
        title: title.trim(),
        message: message.trim(),
        expires_at: editing && keepEnd ? editing.expires_at : expiryFor(days),
      };
      const { error: err } = editing
        ? await supabase.from("library_announcements").update(row).eq("id", editing.id)
        : await supabase.from("library_announcements").insert({ ...row, org_id: orgId });
      if (err) return setError(t(`setup.err.${setupErrorCode(err)}`));
      await qc.invalidateQueries({ queryKey: libAnnKey(orgId) });
      toast(t("libAnn.saved"));
      onClose();
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{editing ? t("libAnn.editTitle") : t("libAnn.add")}</DialogTitle>
            <DialogDescription>{t("libAnn.formHelp")}</DialogDescription>
          </DialogHeader>
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">{t("libAnn.fTitle")}</span>
            <Input
              value={title}
              maxLength={LIB_ANN_TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("libAnn.fTitlePh")}
              autoFocus
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">{t("libAnn.fMessage")}</span>
            <Textarea
              value={message}
              maxLength={LIB_ANN_MESSAGE_MAX}
              rows={5}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t("libAnn.fMessagePh")}
            />
            <span className="text-muted-foreground text-right text-xs">
              {message.trim().length} / {LIB_ANN_MESSAGE_MAX}
            </span>
          </label>
          <div className="grid gap-2 text-sm">
            <span className="font-semibold">{t("libAnn.fShow")}</span>
            {editing && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={keepEnd}
                  onChange={(e) => setKeepEnd(e.target.checked)}
                />
                {t("libAnn.keepEnd")}
              </label>
            )}
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("libAnn.fShow")}>
              {LIB_ANN_EXPIRY_DAYS.map((d) => (
                <Button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={!keepEnd && days === d}
                  disabled={keepEnd}
                  variant={!keepEnd && days === d ? "default" : "outline"}
                  size="sm"
                  onClick={() => setDays(d)}
                >
                  {d ? t("libAnn.days", { count: d }) : t("libAnn.noEnd")}
                </Button>
              ))}
            </div>
          </div>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {t("libAnn.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t("libAnn.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
