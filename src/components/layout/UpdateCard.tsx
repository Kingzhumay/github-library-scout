import { Pin, Rocket } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { groupHighlights, type Highlight, type HighlightType } from "@/lib/release-notes";

/** Colour per highlight kind: green = new, blue = better, amber = fixed (light + dark). */
export const HIGHLIGHT_TONE: Record<HighlightType, { chip: string; dot: string; row: string }> = {
  new: {
    chip: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
    dot: "bg-emerald-500",
    row: "border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/5",
  },
  improved: {
    chip: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
    dot: "bg-sky-500",
    row: "border-sky-500/25 bg-sky-50/70 dark:bg-sky-500/5",
  },
  fixed: {
    chip: "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
    dot: "bg-amber-500",
    row: "border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/5",
  },
};

/**
 * "What's new" card: gradient header with the title, then highlights grouped as
 * New / Improved / Fixed, each line = emoji + bold title + one sentence.
 * Same component for the owner feed, the Super Admin list and the approval preview.
 */
export function UpdateCard({
  title,
  summary,
  highlights,
  date,
  isNew,
  pinned,
  className,
}: {
  title: string;
  summary?: string;
  highlights: Highlight[];
  date?: string;
  isNew?: boolean;
  pinned?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const groups = groupHighlights(highlights);
  return (
    <article
      className={cn(
        "bg-card shadow-soft overflow-hidden rounded-[20px] border border-violet-500/20",
        className,
      )}
    >
      <header className="relative isolate overflow-hidden bg-gradient-to-br from-violet-600 via-indigo-600 to-sky-500 px-4 py-4 text-white">
        <span
          aria-hidden
          className="absolute -top-8 -right-6 -z-10 size-28 rounded-full bg-white/10"
        />
        <span
          aria-hidden
          className="absolute -bottom-10 right-16 -z-10 size-20 rounded-full bg-white/10"
        />
        <div className="flex items-center gap-2 text-[11px] font-bold tracking-wide uppercase">
          <Rocket className="size-4" strokeWidth={2} aria-hidden />
          <span>{t("upd.badge")}</span>
          {pinned && <Pin className="size-3.5" strokeWidth={2} aria-label={t("announce.pinned")} />}
          {isNew && (
            <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[10px] font-extrabold text-violet-700">
              {t("announce.new_badge")}
            </span>
          )}
        </div>
        <h3 className="mt-1.5 text-lg leading-snug font-bold">{title}</h3>
        {summary && <p className="mt-1 text-sm text-white/85">{summary}</p>}
      </header>
      <div className="space-y-3 p-4">
        {groups.map((g) => (
          <section key={g.type} className="space-y-2">
            <h4>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold",
                  HIGHLIGHT_TONE[g.type].chip,
                )}
              >
                <span
                  className={cn("size-1.5 rounded-full", HIGHLIGHT_TONE[g.type].dot)}
                  aria-hidden
                />
                {t(`upd.type.${g.type}`)} · {g.items.length}
              </span>
            </h4>
            <ul className="space-y-2">
              {g.items.map((h, i) => (
                <li
                  key={`${g.type}-${i}`}
                  className={cn("flex gap-3 rounded-2xl border p-3", HIGHLIGHT_TONE[g.type].row)}
                >
                  <span className="text-xl leading-none" aria-hidden>
                    {h.emoji}
                  </span>
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold">{h.title}</p>
                    {h.text && <p className="text-muted-foreground mt-0.5">{h.text}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {date && <p className="text-muted-foreground text-xs">{date}</p>}
      </div>
    </article>
  );
}
