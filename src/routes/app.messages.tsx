import { createFileRoute } from "@tanstack/react-router";
import {
  AlarmClock,
  BookOpen,
  Check,
  Hourglass,
  Pencil,
  Loader2,
  MessageCircle,
  MessageSquareText,
  PartyPopper,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR, whatsappNumber, whatsappUrl } from "@/lib/booking-helpers";
import { useBranch } from "@/lib/branch-context";
import {
  BULK_CATEGORIES,
  BULK_FILTERS,
  amountFor,
  customCategory,
  customTypeId,
  lateDays,
  lateFeeFor,
  matchesFilter,
  matchesSearch,
  suggestedFilter,
  templateKey,
  type BulkCategory,
  type BulkFilter,
  type CategoryId,
  type Recipient,
} from "@/lib/bulk-message-helpers";
import { useMessageRecipients } from "@/lib/bulk-message-queries";
import {
  CUSTOM_TYPES_MAX,
  TEMPLATE_MAX,
  newTypeId,
  readCustomTypes,
  readTemplates,
  writeCustomTypes,
  writeTemplates,
  type MessageVars,
  type MsgLang,
  readMessageSettings,
} from "@/lib/message-templates";
import { useSentToday } from "@/lib/sent-today";
import { branchMsgLang, useMessageFiller, useSaveMessageData } from "@/lib/use-messages";
import { CustomTypeDialog, PlaceholderChips } from "@/components/owner/MessageTemplateParts";
import { LangPicker, TemplateChecks } from "@/components/owner/MessagesSection";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/messages")({
  head: () => ({
    meta: [
      { title: "WhatsApp messages | LibraryPro" },
      { name: "description", content: "Pick students and a message type, then send on WhatsApp." },
      { property: "og:title", content: "WhatsApp messages | LibraryPro" },
      {
        property: "og:description",
        content: "Pick students and a message type, then send on WhatsApp.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const card = "bg-card shadow-soft rounded-[20px] p-4 sm:p-5";

const ICONS: Record<BulkCategory, LucideIcon> = {
  fee: Wallet,
  advance: Hourglass,
  late: AlarmClock,
  renew: RefreshCw,
  welcome: PartyPopper,
  rules: BookOpen,
  custom: PenLine,
};

const tile = (on: boolean) =>
  cn(
    "flex min-h-12 items-center gap-2 rounded-2xl border px-3 py-2 text-left text-sm font-medium transition-colors",
    on ? "border-primary bg-primary/10 text-foreground" : "border-border hover:bg-muted",
  );

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, isLoading, isError, isOwner, limits, viewAs } = useBranch();
  const recipients = useMessageRecipients(branch?.id);
  const [lang, setLang] = useState<MsgLang>(() => branchMsgLang(branch, i18n.language));
  const { templateFor, fill, settings, customTypes, defaults } = useMessageFiller(lang);
  const saveData = useSaveMessageData();
  const today = todayIST();
  const soon = Math.max(branch?.reminder_days ?? 3, 3);
  const canEdit = isOwner && limits.writable && !viewAs;
  const dateLang = lang === "hinglish" ? "en" : lang;

  const [category, setCategory] = useState<CategoryId>("fee");
  const [filter, setFilter] = useState<BulkFilter>("due");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  // A Set keeps the order students were ticked in, so messages show in that order.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editAll, setEditAll] = useState(false);
  /** Messages the owner changed for one student only (this send). */
  const [own, setOwn] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [typeDialog, setTypeDialog] = useState<{ text: string } | null>(null);
  const [savingText, setSavingText] = useState(false);
  const sentLog = useSentToday(branch ? `${branch.id}:${category}` : "");
  const started = useRef(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const all = useMemo(() => recipients.data ?? [], [recipients.data]);
  const byId = useMemo(() => new Map(all.map((r) => [r.id, r])), [all]);

  const typeOf = (c: CategoryId) => {
    const id = customTypeId(c);
    return id ? customTypes.find((x) => x.id === id) : undefined;
  };
  const savedText = (c: CategoryId) => {
    const key = templateKey(c);
    if (key) return templateFor(key);
    return typeOf(c)?.text ?? "";
  };
  const categoryName = (c: CategoryId) =>
    customTypeId(c) ? (typeOf(c)?.name ?? "") : t(`bulkMsg.cat.${c}`);

  const choose = (c: CategoryId) => {
    setCategory(c);
    const saved = savedText(c);
    setText(saved);
    setOwn({});
    setEditingId(null);
    // A custom message starts empty: open the box so the owner can type it.
    setEditAll(!saved.trim());
    // Students come first; only suggest a list while nobody is ticked yet.
    if (selected.size === 0) setFilter(suggestedFilter(c));
  };

  // First load: the branch's message language, and "Fee due".
  useEffect(() => {
    if (started.current || !recipients.isSuccess || !branch) return;
    started.current = true;
    setLang(branchMsgLang(branch, i18n.language));
    choose("fee");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipients.isSuccess, branch]);

  // Language changed → that language's text for the same type.
  useEffect(() => {
    if (!started.current) return;
    if (templateKey(category)) {
      setText(templateFor(templateKey(category)!));
      setOwn({});
      setEditingId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // An own type deleted on another screen → back to Fee due.
  useEffect(() => {
    if (customTypeId(category) && !typeOf(category)) choose("fee");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customTypes]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        BULK_FILTERS.map((f) => [f, all.filter((r) => matchesFilter(r, f, today, soon)).length]),
      ) as Record<BulkFilter, number>,
    [all, today, soon],
  );

  const shown = useMemo(
    () => all.filter((r) => matchesFilter(r, filter, today, soon) && matchesSearch(r, search)),
    [all, filter, search, today, soon],
  );

  const selectedList = [...selected].map((id) => byId.get(id)).filter((r): r is Recipient => !!r);
  const queue = selectedList.filter((r) => !sentLog.sent.has(r.id));
  const doneCount = selectedList.length - queue.length;
  const next = queue[0];

  /** Everything about this student that a message can use. */
  const varsFor = (r: Recipient): MessageVars => {
    const amount = amountFor(r, category);
    const late = lateFeeFor(r, settings);
    const days = lateDays(r);
    return {
      name: r.name,
      mobile: r.phone ?? "",
      seat: r.seat ?? "",
      start: r.start ? formatDate(r.start, dateLang) : "",
      date: r.till ? formatDate(r.till, dateLang) : "",
      days_left: r.daysLeft !== null && r.daysLeft >= 0 ? String(r.daysLeft) : "",
      amount: formatINR(amount),
      fee: r.fee > 0 ? formatINR(r.fee) : "",
      due: r.balance > 0 ? formatINR(r.balance) : "",
      late_days: days > 0 ? String(days) : "",
      late_fee: late > 0 ? formatINR(late) : "",
      total: late > 0 ? formatINR(amount + late) : "",
    };
  };
  const messageFor = (r: Recipient) => own[r.id] ?? fill(text, varsFor(r));

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const s = new Set(prev);
      if (on) s.add(id);
      else s.delete(id);
      return s;
    });

  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const selectShown = (on: boolean) =>
    setSelected((prev) => {
      const s = new Set(prev);
      for (const r of shown) {
        if (on) s.add(r.id);
        else s.delete(r.id);
      }
      return s;
    });

  const key = templateKey(category);
  const ownType = typeOf(category);
  const changed = category !== "custom" && text.trim() !== savedText(category).trim();

  /** Save the text in the box as this type's text for always. */
  const saveText = async () => {
    if (!branch || !text.trim()) return;
    setSavingText(true);
    const err = await saveData(branch.id, (cur) => {
      if (key) {
        const same = text.trim() === defaults[key].trim();
        return writeTemplates(cur, { ...readTemplates(cur, lang), [key]: same ? "" : text }, lang);
      }
      const list = readCustomTypes(cur).map((x) =>
        ownType && x.id === ownType.id ? { ...x, text: text.trim() } : x,
      );
      return writeCustomTypes(cur, list);
    });
    setSavingText(false);
    if (err) toast.error(t(err));
    else toast(t("bulkMsg.textSaved"));
  };

  const addType = async (v: { name: string; text: string }) => {
    if (!branch) return "auth.notConfigured";
    const id = newTypeId();
    const err = await saveData(branch.id, (cur) =>
      writeCustomTypes(cur, [...readCustomTypes(cur), { id, ...v }]),
    );
    if (!err) {
      toast(t("msgTypes.saved"));
      setCategory(customCategory(id));
      setText(v.text);
      setOwn({});
      setEditAll(false);
    }
    return err;
  };

  if (isLoading || (branch && recipients.isLoading)) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 rounded-[20px]" />
        <Skeleton className="h-32 rounded-[20px]" />
        <Skeleton className="h-40 rounded-[20px]" />
      </div>
    );
  }

  if (isError || !branch) {
    return (
      <section className={cn(card, "py-10 text-center")}>
        <h1 className="text-2xl font-bold tracking-tight">{t("bulkMsg.title")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  const htmlLang = lang === "hinglish" ? "hi-Latn" : lang;

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">{t("bulkMsg.title")}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t("bulkMsg.subtitle")}</p>
      </header>

      {recipients.isError && (
        <section className={cn(card, "text-center")} role="alert">
          <p className="text-sm">{t("bulkMsg.loadError")}</p>
          <Button
            variant="outline"
            className="mt-3 min-h-11 rounded-full"
            onClick={() => void recipients.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </section>
      )}

      {/* 1. Students */}
      <section className={card} aria-labelledby="bm-who">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="bm-who" className="font-semibold">
            {t("bulkMsg.step1")}
          </h2>
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-primary flex min-h-9 items-center gap-1 text-xs font-semibold"
            >
              <X className="size-3.5" aria-hidden />
              {t("bulkMsg.clearSelected", { count: selected.size })}
            </button>
          )}
        </div>
        <div className="relative mt-3">
          <Search
            className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("bulkMsg.search")}
            aria-label={t("bulkMsg.search")}
            className="min-h-11 rounded-xl pl-9"
          />
        </div>
        <div className="lp-chip-scroll -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
          {BULK_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "min-h-10 shrink-0 rounded-full border px-3 text-sm font-medium",
                filter === f
                  ? "bg-primary text-primary-foreground border-transparent"
                  : "hover:bg-muted",
              )}
            >
              {t(`bulkMsg.filter.${f}`)} · {counts[f]}
            </button>
          ))}
        </div>
        {shown.length > 0 && (
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 px-1 text-sm font-medium">
            <Checkbox checked={allShownSelected} onCheckedChange={(v) => selectShown(v === true)} />
            {t("bulkMsg.selectAll", { count: shown.length })}
          </label>
        )}
        {shown.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {all.length === 0
              ? t("bulkMsg.noStudents")
              : search.trim()
                ? t("bulkMsg.noMatch")
                : t("bulkMsg.noneHere")}
          </p>
        ) : (
          <ul className="divide-border mt-1 max-h-[26rem] divide-y overflow-y-auto">
            {shown.map((r) => {
              const sent = sentLog.sent.has(r.id);
              const due = r.balance;
              return (
                <li key={r.id} className="flex items-center gap-3 py-2">
                  <Checkbox
                    id={`bm-${r.id}`}
                    checked={selected.has(r.id)}
                    onCheckedChange={(v) => toggle(r.id, v === true)}
                    aria-label={r.name}
                  />
                  <label htmlFor={`bm-${r.id}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate font-medium">{r.name}</span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {[
                        r.phone && whatsappNumber(r.phone) ? r.phone : t("bulkMsg.noPhone"),
                        r.seat && t("bulkMsg.seat", { seat: r.seat }),
                        r.till && t("bulkMsg.till", { date: formatDate(r.till, i18n.language) }),
                        due > 0 && t("bulkMsg.due", { amount: formatINR(due) }),
                        lateDays(r) > 0 && t("bulkMsg.lateBy", { count: lateDays(r) }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </label>
                  {sent && (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#128C4A]">
                      <Check className="size-4" aria-hidden />
                      {t("bulkMsg.sent")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 2. Message type + language */}
      <section className={card} aria-labelledby="bm-type">
        <h2 id="bm-type" className="font-semibold">
          {t("bulkMsg.step2")}
        </h2>
        <div
          role="radiogroup"
          aria-labelledby="bm-type"
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
        >
          {BULK_CATEGORIES.map((c) => {
            const Icon = ICONS[c];
            const on = category === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => choose(c)}
                className={tile(on)}
              >
                <Icon
                  className={cn("size-5 shrink-0", on ? "text-primary" : "text-muted-foreground")}
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="min-w-0 break-words">{t(`bulkMsg.cat.${c}`)}</span>
              </button>
            );
          })}
          {customTypes.map((ty) => {
            const c = customCategory(ty.id);
            const on = category === c;
            return (
              <button
                key={ty.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => choose(c)}
                className={tile(on)}
              >
                <MessageSquareText
                  className={cn("size-5 shrink-0", on ? "text-primary" : "text-muted-foreground")}
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="min-w-0 break-words">{ty.name}</span>
              </button>
            );
          })}
          {canEdit && customTypes.length < CUSTOM_TYPES_MAX && (
            <button
              type="button"
              onClick={() => setTypeDialog({ text: category === "custom" ? text : "" })}
              className="border-border text-primary hover:bg-muted flex min-h-12 items-center gap-2 rounded-2xl border border-dashed px-3 py-2 text-left text-sm font-semibold"
            >
              <Plus className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
              <span className="min-w-0 break-words">{t("msgTypes.add")}</span>
            </button>
          )}
        </div>
        <div className="mt-4 grid gap-1.5">
          <span id="bm-lang" className="text-sm font-medium">
            {t("bulkMsg.lang")}
          </span>
          <LangPicker value={lang} onChange={setLang} labelledBy="bm-lang" />
        </div>
      </section>

      {/* 3. Ready messages, one per student */}
      <section className={card} aria-labelledby="bm-text">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="bm-text" className="font-semibold">
            {t("bulkMsg.step3")} · {categoryName(category)}
            {selectedList.length > 0 && (
              <span className="text-muted-foreground font-normal">
                {" "}
                ({t("bulkMsg.count", { count: selectedList.length })})
              </span>
            )}
          </h2>
          <Button
            type="button"
            variant={editAll ? "default" : "outline"}
            onClick={() => setEditAll((v) => !v)}
            aria-expanded={editAll}
            className="min-h-10 rounded-full"
          >
            {editAll ? (
              <Check className="size-4" aria-hidden />
            ) : (
              <Pencil className="size-4" aria-hidden />
            )}
            {editAll ? t("bulkMsg.editAllDone") : t("bulkMsg.editAll")}
          </Button>
        </div>

        {/* One text for everyone; each student's details are filled in below. */}
        {editAll && (
          <div className="bg-muted/50 mt-3 grid gap-3 rounded-xl p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="bm-textarea" className="text-sm font-semibold">
                {t("bulkMsg.editAll")}
              </label>
              {changed && (
                <button
                  type="button"
                  onClick={() => setText(savedText(category))}
                  className="text-primary flex min-h-9 items-center gap-1 text-xs font-semibold"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {t("bulkMsg.resetText")}
                </button>
              )}
            </div>
            <Textarea
              id="bm-textarea"
              ref={textRef}
              lang={htmlLang}
              value={text}
              maxLength={TEMPLATE_MAX}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("bulkMsg.customPlaceholder")}
              className="bg-background min-h-40 rounded-xl text-sm"
            />
            <PlaceholderChips textareaRef={textRef} value={text} onChange={setText} />
            <TemplateChecks
              text={text}
              extraKeys={readMessageSettings(branch?.seat_colors).extras.map((x) => x.key)}
            />
            <p className="text-muted-foreground text-xs break-words">
              {t("bulkMsg.templateHelp")} {t("bulkMsg.textHelp")}
            </p>
            {canEdit && text.trim() && (changed || category === "custom") && (
              <div className="flex flex-wrap gap-2">
                {changed && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={savingText}
                    onClick={() => void saveText()}
                    className="min-h-10 rounded-full"
                  >
                    {savingText ? (
                      <Loader2 className="size-4 animate-spin" aria-hidden />
                    ) : (
                      <Save className="size-4" aria-hidden />
                    )}
                    {t("bulkMsg.saveText")}
                  </Button>
                )}
                {category === "custom" && customTypes.length < CUSTOM_TYPES_MAX && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setTypeDialog({ text })}
                    className="min-h-10 rounded-full"
                  >
                    <Plus className="size-4" aria-hidden />
                    {t("bulkMsg.saveAsType")}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}

        {selectedList.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">{t("bulkMsg.pickHint")}</p>
        ) : !text.trim() && Object.keys(own).length === 0 ? (
          <p className="text-destructive mt-3 text-sm">{t("bulkMsg.needText")}</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {selectedList.map((r) => {
              const sent = sentLog.sent.has(r.id);
              const editing = editingId === r.id;
              const msg = messageFor(r);
              const hasPhone = !!(r.phone && whatsappNumber(r.phone));
              return (
                <li key={r.id} className="border-border rounded-2xl border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{r.name}</p>
                      <p className="text-muted-foreground truncate text-xs">
                        {[
                          hasPhone ? r.phone : t("bulkMsg.noPhone"),
                          r.seat && t("bulkMsg.seat", { seat: r.seat }),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {sent && (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#128C4A]">
                        <Check className="size-4" aria-hidden />
                        {t("bulkMsg.sent")}
                      </span>
                    )}
                  </div>
                  {editing ? (
                    <Textarea
                      value={msg}
                      lang={htmlLang}
                      maxLength={TEMPLATE_MAX}
                      onChange={(e) => setOwn((o) => ({ ...o, [r.id]: e.target.value }))}
                      aria-label={t("bulkMsg.preview", { name: r.name })}
                      className="mt-2 min-h-40 rounded-xl text-sm"
                      autoFocus
                    />
                  ) : (
                    <pre
                      lang={htmlLang}
                      className="bg-muted mt-2 rounded-xl p-3 font-sans text-sm break-words whitespace-pre-wrap"
                    >
                      {msg}
                    </pre>
                  )}
                  {own[r.id] !== undefined && (
                    <p className="text-muted-foreground mt-1 text-xs">{t("bulkMsg.editedNote")}</p>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditingId(editing ? null : r.id)}
                      className="min-h-10 rounded-full"
                    >
                      {editing ? (
                        <Check className="size-4" aria-hidden />
                      ) : (
                        <Pencil className="size-4" aria-hidden />
                      )}
                      {editing ? t("bulkMsg.doneOne") : t("bulkMsg.editOne")}
                    </Button>
                    {own[r.id] !== undefined && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setOwn((o) => {
                            const n = { ...o };
                            delete n[r.id];
                            return n;
                          });
                          setEditingId(null);
                        }}
                        className="min-h-10 rounded-full"
                      >
                        <RotateCcw className="size-4" aria-hidden />
                        {t("bulkMsg.resetOne")}
                      </Button>
                    )}
                    <a
                      href={whatsappUrl(r.phone, msg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => sentLog.mark(r.id)}
                      aria-label={t("bulkMsg.sendTo", { name: r.name })}
                      className="ml-auto flex min-h-10 items-center gap-2 rounded-full bg-[#25D366] px-4 text-sm font-semibold text-white"
                    >
                      <MessageCircle className="size-4" strokeWidth={1.75} aria-hidden />
                      {t("bulkMsg.sendOne")}
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 4. Send one by one */}
      <section className={card} aria-labelledby="bm-send" aria-live="polite">
        <h2 id="bm-send" className="font-semibold">
          {t("bulkMsg.step4")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          {t("bulkMsg.progress", { selected: selected.size, sent: doneCount })}
        </p>
        {next && !messageFor(next).trim() ? (
          <p className="text-destructive mt-3 text-sm">{t("bulkMsg.needText")}</p>
        ) : next ? (
          <>
            <a
              href={whatsappUrl(next.phone, messageFor(next))}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => sentLog.mark(next.id)}
              className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-4 font-semibold text-white"
            >
              <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
              <span className="truncate">
                {t("bulkMsg.sendNext", {
                  name: next.name,
                  n: doneCount + 1,
                  total: doneCount + queue.length,
                })}
              </span>
            </a>
            <p className="text-muted-foreground mt-2 text-xs">{t("bulkMsg.sendHelp")}</p>
          </>
        ) : selected.size === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">{t("bulkMsg.pickSomeone")}</p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="flex items-center gap-1 text-sm font-semibold text-[#128C4A]">
              <Check className="size-4" aria-hidden />
              {t("bulkMsg.allDone")}
            </p>
            <Button variant="outline" className="min-h-10 rounded-full" onClick={sentLog.clear}>
              {t("bulkMsg.sendAgain")}
            </Button>
          </div>
        )}
      </section>

      <CustomTypeDialog
        open={typeDialog !== null}
        initial={typeDialog ? { text: typeDialog.text } : null}
        onClose={() => setTypeDialog(null)}
        onSave={addType}
      />
    </div>
  );
}
