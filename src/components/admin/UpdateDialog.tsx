import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { PlanTargetPicker } from "@/components/admin/PlanTargetPicker";
import { HIGHLIGHT_TONE, UpdateCard } from "@/components/layout/UpdateCard";
import { todayIST } from "@/lib/admin-data";
import {
  ANNOUNCEMENT_TARGETS,
  expiryEndOfDayIST,
  type AnnouncementTarget,
} from "@/lib/income-helpers";
import type { AnnouncementRow } from "@/lib/income-queries";
import {
  DEFAULT_EMOJI,
  HIGHLIGHT_TEXT_MAX,
  HIGHLIGHT_TITLE_MAX,
  HIGHLIGHT_TYPES,
  MAX_HIGHLIGHTS,
  parseHighlights,
  summaryFromMessage,
  updatePlainText,
  validateUpdate,
  type Highlight,
  type Release,
} from "@/lib/release-notes";
import { getSupabase } from "@/lib/supabase";
import { usePushToOwners } from "@/lib/use-push-to-owners";
import { cn } from "@/lib/utils";

/** What the dialog works on: a release from code (no row yet), a saved row, or a blank update. */
export type UpdateSource =
  { kind: "release"; release: Release } | { kind: "row"; row: AnnouncementRow } | { kind: "blank" };

const QUICK_EMOJI = [
  "✨",
  "🚀",
  "⚡",
  "📋",
  "📊",
  "💰",
  "🔔",
  "🪑",
  "📶",
  "🎉",
  "🛠️",
  "🐞",
  "🔒",
  "📱",
];

function initial(source: UpdateSource) {
  if (source.kind === "release") {
    const r = source.release;
    return {
      title: r.title,
      summary: r.summary,
      highlights: r.highlights,
      planIds: [] as string[],
      target: "all" as AnnouncementTarget,
      pinned: false,
      expiry: "",
    };
  }
  if (source.kind === "row") {
    const r = source.row;
    const hl = parseHighlights(r.highlights);
    return {
      title: r.title,
      summary: summaryFromMessage(r.message, hl),
      highlights: hl,
      planIds: r.plan_ids ?? [],
      target: (r.target === "selected" ? "all" : r.target) as AnnouncementTarget,
      pinned: r.pinned,
      expiry: r.expires_at ? r.expires_at.slice(0, 10) : "",
    };
  }
  return {
    title: "",
    summary: "",
    highlights: [{ type: "new", emoji: DEFAULT_EMOJI.new, title: "", text: "" }] as Highlight[],
    planIds: [] as string[],
    target: "all" as AnnouncementTarget,
    pinned: false,
    expiry: "",
  };
}

/**
 * Super Admin: check, edit and approve a "What's new" update before owners see it.
 * Nothing reaches owners until "Approve & publish". Skip keeps a row so the same
 * release is never offered again.
 */
export function UpdateDialog({
  source,
  onClose,
  updatesReady,
}: {
  source: UpdateSource | null;
  onClose: () => void;
  updatesReady: boolean;
}) {
  const { t } = useTranslation();
  const pushToOwners = usePushToOwners();
  const queryClient = useQueryClient();
  const open = !!source;
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [items, setItems] = useState<Highlight[]>([]);
  const [planIds, setPlanIds] = useState<string[]>([]);
  const [target, setTarget] = useState<AnnouncementTarget>("all");
  const [pinned, setPinned] = useState(false);
  const [expiry, setExpiry] = useState("");
  const [preview, setPreview] = useState(true);
  const [busy, setBusy] = useState<null | "draft" | "publish" | "skip">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!source) return;
    const v = initial(source);
    setTitle(v.title);
    setSummary(v.summary);
    setItems(v.highlights.map((h) => ({ ...h })));
    setPlanIds(v.planIds);
    setTarget(v.target);
    setPinned(v.pinned);
    setExpiry(v.expiry);
    setError(null);
    setPreview(true);
  }, [source]);

  const row = source?.kind === "row" ? source.row : null;
  const release = source?.kind === "release" ? source.release : null;
  const isPublished = row?.status === "published" || (row && !row.status);
  const clean = parseHighlights(items);

  const setItem = (i: number, patch: Partial<Highlight>) =>
    setItems((list) =>
      list.map((h, j) => {
        if (j !== i) return h;
        const next = { ...h, ...patch };
        // Changing the type swaps the emoji only when it was still the default one.
        if (patch.type && h.emoji === DEFAULT_EMOJI[h.type]) next.emoji = DEFAULT_EMOJI[patch.type];
        return next;
      }),
    );
  const move = (i: number, d: -1 | 1) =>
    setItems((list) => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const copy = [...list];
      const a = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = a;
      return copy;
    });

  const done = async (msg: string) => {
    await queryClient.invalidateQueries({ queryKey: ["announcements"] });
    toast.success(msg);
    onClose();
  };

  const save = async (status: "draft" | "published") => {
    const err = validateUpdate(title, clean);
    if (err) return setError(t(`upd.err.${err}`));
    if (expiry && expiry < todayIST()) return setError(t("announce.errExpiry"));
    if (!updatesReady) return setError(t("upd.needsDb"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("announce.saveFailed"));
    setBusy(status === "draft" ? "draft" : "publish");
    setError(null);
    const fields = {
      title: title.trim(),
      message: updatePlainText(summary, clean),
      kind: "update",
      status,
      highlights: clean,
      plan_ids: planIds,
      target,
      pinned,
      expires_at: expiryEndOfDayIST(expiry),
      banner: null,
    };
    const res = row
      ? await supabase
          .from("announcements")
          .update(
            // A draft that gets approved moves to the top of the owners' feed.
            status === "published" && row.status === "draft"
              ? { ...fields, created_at: new Date().toISOString() }
              : fields,
          )
          .eq("id", row.id)
      : await supabase
          .from("announcements")
          .insert({ ...fields, release_id: release?.id ?? null })
          .select("id")
          .maybeSingle();
    setBusy(null);
    if (res.error) {
      if (res.error.code === "23505") {
        await queryClient.invalidateQueries({ queryKey: ["announcements"] });
        return setError(t("upd.alreadyHandled"));
      }
      return setError(t("announce.saveFailed"));
    }
    // Pehli baar publish (naya ya draft → published) = owners ke phones par push. Edit par nahi.
    if (status === "published" && !isPublished) {
      const id = row?.id ?? (res.data as { id?: string } | null)?.id ?? null;
      if (id) void pushToOwners(id);
    }
    await done(
      status === "draft"
        ? t("upd.savedDraft")
        : isPublished
          ? t("upd.savedChanges")
          : t("upd.published"),
    );
  };

  const skip = async () => {
    if (!release && row?.status !== "draft") return;
    if (!window.confirm(t("upd.skipConfirm"))) return;
    const supabase = getSupabase();
    if (!supabase) return;
    setBusy("skip");
    const res = row
      ? await supabase.from("announcements").update({ status: "skipped" }).eq("id", row.id)
      : await supabase.from("announcements").insert({
          title: release!.title,
          message: updatePlainText(release!.summary, release!.highlights),
          kind: "update",
          status: "skipped",
          release_id: release!.id,
          highlights: release!.highlights,
        });
    setBusy(null);
    if (res.error && res.error.code !== "23505") return setError(t("announce.saveFailed"));
    await done(t("upd.skipped"));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={cn(dialogClass, "sm:max-w-2xl")}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>
            {isPublished
              ? t("upd.editTitle")
              : release || row
                ? t("upd.reviewTitle")
                : t("upd.newTitle")}
          </DialogTitle>
          <DialogDescription>
            {isPublished ? t("upd.editHelp") : t("upd.reviewHelp")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <Field id="upd-title" label={t("announce.title")}>
            <Input
              id="upd-title"
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </Field>
          <Field id="upd-summary" label={t("upd.summary")}>
            <Input
              id="upd-summary"
              maxLength={160}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder={t("upd.summaryPh")}
              className="min-h-11 rounded-xl"
            />
          </Field>

          <section className="grid gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {t("upd.highlights")} ({items.length}/{MAX_HIGHLIGHTS})
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={items.length >= MAX_HIGHLIGHTS}
                className="min-h-10 rounded-full"
                onClick={() =>
                  setItems((l) => [
                    ...l,
                    { type: "new", emoji: DEFAULT_EMOJI.new, title: "", text: "" },
                  ])
                }
              >
                <Plus strokeWidth={1.75} aria-hidden />
                {t("upd.addLine")}
              </Button>
            </div>
            {items.map((h, i) => (
              <div
                key={i}
                className={cn("grid gap-2 rounded-2xl border p-3", HIGHLIGHT_TONE[h.type].row)}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {HIGHLIGHT_TYPES.map((ty) => (
                    <button
                      key={ty}
                      type="button"
                      aria-pressed={h.type === ty}
                      onClick={() => setItem(i, { type: ty })}
                      className={cn(
                        "min-h-9 rounded-full px-3 text-xs font-bold ring-2 ring-transparent",
                        HIGHLIGHT_TONE[ty].chip,
                        h.type === ty ? "ring-current" : "opacity-60",
                      )}
                    >
                      {t(`upd.type.${ty}`)}
                    </button>
                  ))}
                  <div className="ml-auto flex items-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9 rounded-full"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      aria-label={t("upd.moveUp")}
                    >
                      <ArrowUp strokeWidth={1.75} aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9 rounded-full"
                      disabled={i === items.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label={t("upd.moveDown")}
                    >
                      <ArrowDown strokeWidth={1.75} aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-destructive size-9 rounded-full"
                      onClick={() => setItems((l) => l.filter((_, j) => j !== i))}
                      aria-label={t("upd.removeLine")}
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden />
                    </Button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Input
                    aria-label={t("upd.emoji")}
                    value={h.emoji}
                    maxLength={8}
                    onChange={(e) => setItem(i, { emoji: e.target.value })}
                    className="bg-background min-h-11 w-14 shrink-0 rounded-xl text-center text-lg"
                  />
                  <Input
                    aria-label={t("upd.lineTitle")}
                    placeholder={t("upd.lineTitle")}
                    value={h.title}
                    maxLength={HIGHLIGHT_TITLE_MAX}
                    onChange={(e) => setItem(i, { title: e.target.value })}
                    className="bg-background min-h-11 rounded-xl font-semibold"
                  />
                </div>
                <div className="flex flex-wrap gap-1" aria-label={t("upd.emoji")}>
                  {QUICK_EMOJI.map((e) => (
                    <button
                      key={e}
                      type="button"
                      onClick={() => setItem(i, { emoji: e })}
                      className={cn(
                        "hover:bg-background size-8 rounded-lg text-base",
                        h.emoji === e && "bg-background ring-primary ring-1",
                      )}
                    >
                      {e}
                    </button>
                  ))}
                </div>
                <Textarea
                  aria-label={t("upd.lineText")}
                  placeholder={t("upd.lineText")}
                  rows={2}
                  maxLength={HIGHLIGHT_TEXT_MAX}
                  value={h.text}
                  onChange={(e) => setItem(i, { text: e.target.value })}
                  className="bg-background rounded-xl"
                />
              </div>
            ))}
          </section>

          <PlanTargetPicker value={planIds} onChange={setPlanIds} disabled={!updatesReady} />

          <Field id="upd-target" label={t("announce.audience")}>
            <select
              id="upd-target"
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
            <label htmlFor="upd-pinned" className="text-sm font-medium">
              {t("announce.pinToTop")}
            </label>
            <Switch id="upd-pinned" checked={pinned} onCheckedChange={setPinned} />
          </div>
          <Field id="upd-expiry" label={t("announce.expiryOptional")}>
            <Input
              id="upd-expiry"
              type="date"
              min={todayIST()}
              value={expiry}
              onChange={(e) => setExpiry(e.target.value)}
              className="min-h-11 rounded-xl"
            />
          </Field>

          <section className="grid gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-11 rounded-full"
              onClick={() => setPreview((p) => !p)}
            >
              {preview ? (
                <EyeOff strokeWidth={1.75} aria-hidden />
              ) : (
                <Eye strokeWidth={1.75} aria-hidden />
              )}
              {preview ? t("upd.hidePreview") : t("upd.showPreview")}
            </Button>
            {preview && (
              <div className="bg-muted/50 rounded-[24px] p-3">
                <p className="text-muted-foreground mb-2 text-xs font-medium">
                  {t("upd.previewNote")}
                </p>
                <UpdateCard
                  title={title.trim() || t("announce.title")}
                  summary={summary.trim()}
                  highlights={clean}
                  isNew
                  pinned={pinned}
                />
              </div>
            )}
          </section>

          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          {(release || row?.status === "draft") && (
            <Button
              type="button"
              variant="ghost"
              disabled={!!busy || !updatesReady}
              className="text-muted-foreground min-h-11 rounded-full"
              onClick={() => void skip()}
            >
              {busy === "skip" && <Loader2 className="animate-spin" aria-hidden />}
              {t("upd.skip")}
            </Button>
          )}
          {!isPublished && (
            <Button
              type="button"
              variant="outline"
              disabled={!!busy}
              className="min-h-11 rounded-full"
              onClick={() => void save("draft")}
            >
              {busy === "draft" && <Loader2 className="animate-spin" aria-hidden />}
              {t("upd.saveDraft")}
            </Button>
          )}
          <Button
            type="button"
            disabled={!!busy}
            className="bg-brand-gradient text-brand-foreground min-h-11 rounded-full px-5"
            onClick={() => void save("published")}
          >
            {busy === "publish" && <Loader2 className="animate-spin" aria-hidden />}
            {isPublished ? t("upd.saveChanges") : t("upd.approvePublish")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
