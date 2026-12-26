import { createFileRoute } from "@tanstack/react-router";
import {
  AlarmClock,
  BookOpen,
  Check,
  Hourglass,
  MessageCircle,
  PartyPopper,
  PenLine,
  RefreshCw,
  RotateCcw,
  Search,
  Wallet,
  type LucideIcon,
} from "lucide-react";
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
  SUGGESTED_FILTER,
  amountFor,
  matchesFilter,
  templateKey,
  type BulkCategory,
  type BulkFilter,
  type Recipient,
} from "@/lib/bulk-message-helpers";
import { useMessageRecipients } from "@/lib/bulk-message-queries";
import { TEMPLATE_MAX } from "@/lib/message-templates";
import { useSentToday } from "@/lib/sent-today";
import { useMessageFiller } from "@/lib/use-messages";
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

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, isLoading, isError } = useBranch();
  const recipients = useMessageRecipients(branch?.id);
  const { templateFor, fill } = useMessageFiller();
  const today = todayIST();
  const soon = Math.max(branch?.reminder_days ?? 3, 3);

  const [category, setCategory] = useState<BulkCategory>("fee");
  const [filter, setFilter] = useState<BulkFilter>("due");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const sentLog = useSentToday(branch ? `${branch.id}:${category}` : "");
  const started = useRef(false);

  const all = useMemo(() => recipients.data ?? [], [recipients.data]);

  const savedText = (c: BulkCategory) => {
    const key = templateKey(c);
    return key ? templateFor(key) : "";
  };

  const choose = (c: BulkCategory, list: Recipient[] = all) => {
    const f = SUGGESTED_FILTER[c];
    setCategory(c);
    setFilter(f);
    setText(savedText(c));
    setSelected(new Set(list.filter((r) => matchesFilter(r, f, today, soon)).map((r) => r.id)));
  };

  // First load: start with "Fee due" and its students already ticked.
  useEffect(() => {
    if (started.current || !recipients.isSuccess || !branch) return;
    started.current = true;
    choose("fee", recipients.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipients.isSuccess, branch]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        BULK_FILTERS.map((f) => [f, all.filter((r) => matchesFilter(r, f, today, soon)).length]),
      ) as Record<BulkFilter, number>,
    [all, today, soon],
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter(
      (r) =>
        matchesFilter(r, filter, today, soon) &&
        (!q || r.name.toLowerCase().includes(q) || (r.phone ?? "").includes(q)),
    );
  }, [all, filter, search, today, soon]);

  const queue = all.filter((r) => selected.has(r.id) && !sentLog.sent.has(r.id));
  const doneCount = all.filter((r) => selected.has(r.id) && sentLog.sent.has(r.id)).length;
  const next = queue[0];

  const messageFor = (r: Recipient) =>
    fill(text, {
      name: r.name,
      amount: formatINR(amountFor(r, category)),
      date: r.till ? formatDate(r.till, i18n.language) : "",
      seat: r.seat ?? "",
    });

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

  if (isLoading || (branch && recipients.isLoading)) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 rounded-[20px]" />
        <Skeleton className="h-40 rounded-[20px]" />
        <Skeleton className="h-64 rounded-[20px]" />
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

      <section className={card} aria-labelledby="bm-type">
        <h2 id="bm-type" className="font-semibold">
          {t("bulkMsg.step1")}
        </h2>
        <div
          role="radiogroup"
          aria-labelledby="bm-type"
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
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
                className={cn(
                  "flex min-h-12 items-center gap-2 rounded-2xl border px-3 py-2 text-left text-sm font-medium transition-colors",
                  on
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border hover:bg-muted",
                )}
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
        </div>
      </section>

      <section className={card} aria-labelledby="bm-text">
        <div className="flex items-center justify-between gap-2">
          <h2 id="bm-text" className="font-semibold">
            <label htmlFor="bm-textarea">{t("bulkMsg.step2")}</label>
          </h2>
          {category !== "custom" && text.trim() !== savedText(category).trim() && (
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
          value={text}
          maxLength={TEMPLATE_MAX}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("bulkMsg.customPlaceholder")}
          className="mt-3 min-h-36 rounded-xl text-sm"
        />
        <p className="text-muted-foreground mt-2 text-xs break-words">{t("bulkMsg.textHelp")}</p>
      </section>

      <section className={card} aria-labelledby="bm-who">
        <h2 id="bm-who" className="font-semibold">
          {t("bulkMsg.step3")}
        </h2>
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
        <div className="relative mt-3">
          <Search
            className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("bulkMsg.search")}
            aria-label={t("bulkMsg.search")}
            className="min-h-11 rounded-xl pl-9"
          />
        </div>
        {shown.length > 0 && (
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 px-1 text-sm font-medium">
            <Checkbox checked={allShownSelected} onCheckedChange={(v) => selectShown(v === true)} />
            {t("bulkMsg.selectAll", { count: shown.length })}
          </label>
        )}
        {shown.length === 0 ? (
          <p className="text-muted-foreground py-8 text-center text-sm">
            {all.length === 0 ? t("bulkMsg.noStudents") : t("bulkMsg.noneHere")}
          </p>
        ) : (
          <ul className="divide-border mt-1 divide-y">
            {shown.map((r) => {
              const sent = sentLog.sent.has(r.id);
              const amount = amountFor(r, category);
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
                        r.seat && t("bulkMsg.seat", { seat: r.seat }),
                        r.till && t("bulkMsg.till", { date: formatDate(r.till, i18n.language) }),
                        amount > 0 && formatINR(amount),
                        !whatsappNumber(r.phone) && t("bulkMsg.noPhone"),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </label>
                  {sent ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-[#128C4A]">
                      <Check className="size-4" aria-hidden />
                      {t("bulkMsg.sent")}
                    </span>
                  ) : (
                    <a
                      href={whatsappUrl(r.phone, messageFor(r))}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => sentLog.mark(r.id)}
                      aria-label={t("bulkMsg.sendTo", { name: r.name })}
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#25D366]/15 text-[#128C4A]"
                    >
                      <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="bm-send" aria-live="polite">
        <h2 id="bm-send" className="font-semibold">
          {t("bulkMsg.step4")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          {t("bulkMsg.progress", { selected: selected.size, sent: doneCount })}
        </p>
        {!text.trim() ? (
          <p className="text-destructive mt-3 text-sm">{t("bulkMsg.needText")}</p>
        ) : next ? (
          <>
            <p className="text-muted-foreground mt-3 text-xs font-semibold">
              {t("bulkMsg.preview", { name: next.name })}
            </p>
            <pre className="bg-muted mt-1 max-h-56 overflow-y-auto rounded-xl p-3 font-sans text-sm whitespace-pre-wrap">
              {messageFor(next)}
            </pre>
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
    </div>
  );
}
