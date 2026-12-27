import { Check, MessageCircle, Send, Sun } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import type { DueRow } from "@/lib/booking-queries";
import { morningDue, sentKey } from "@/lib/home-helpers";
import { useMessages } from "@/lib/use-messages";
import { cn } from "@/lib/utils";

function readSent(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

/**
 * 27 Dec: "aaj kiski fees due hai" — the owner's morning list on Home. Uses the dues
 * already loaded for Home (no extra request). Each tap opens WhatsApp with the ready
 * reminder and ticks the row; "Next" walks through the list one by one.
 */
export function MorningDue({ branchId, rows }: { branchId: string; rows: DueRow[] }) {
  const { t, i18n } = useTranslation();
  const msg = useMessages();
  const day = todayIST();
  const key = sentKey(branchId, day);
  const [sent, setSent] = useState<Set<string>>(() => readSent(key));
  useEffect(() => setSent(readSent(key)), [key]);
  const list = useMemo(() => morningDue(rows), [rows]);
  if (!list.length) return null;

  const total = list.reduce((s, r) => s + Math.max(0, Number(r.balance_due)), 0);
  const hour = Number(
    new Intl.DateTimeFormat("en-IN", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }).format(new Date()),
  );
  const greet = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const mark = (id: string) => {
    const next = new Set(sent).add(id);
    setSent(next);
    try {
      localStorage.setItem(key, JSON.stringify([...next]));
    } catch {
      /* private mode: ticks just don't persist */
    }
  };
  const link = (r: DueRow) =>
    whatsappUrl(
      r.student?.phone,
      msg(Number(r.balance_due) > 0 ? "fee" : "renew", {
        name: r.student?.name ?? "",
        amount: formatINR(Math.max(0, Number(r.balance_due))),
        date: formatDate(r.end_date, i18n.language),
      }),
    );
  const nextRow = list.find((r) => !sent.has(r.booking_id) && r.student?.phone);
  const done = list.filter((r) => sent.has(r.booking_id)).length;

  return (
    <section className="space-y-2">
      <div className="bg-brand-gradient text-brand-foreground shadow-glow rounded-[20px] p-4">
        <p className="flex items-center gap-2 text-sm font-semibold opacity-90">
          <Sun className="size-4" aria-hidden />
          {t(`sa27.morning.greet.${greet}`)}
        </p>
        <p className="mt-1 text-lg leading-tight font-bold">
          {t("sa27.morning.title", { count: list.length })}
        </p>
        <p className="text-sm opacity-90">
          {total > 0 && t("sa27.morning.total", { amount: formatINR(total) })}
          {total > 0 && " · "}
          {t("sa27.morning.sent", { done, count: list.length })}
        </p>
        {nextRow && (
          <Button
            asChild
            variant="secondary"
            className="mt-3 min-h-11 w-full rounded-full font-bold"
          >
            <a
              href={link(nextRow)}
              target="_blank"
              rel="noreferrer"
              onClick={() => mark(nextRow.booking_id)}
            >
              <Send aria-hidden />
              {t("sa27.morning.next", { name: nextRow.student?.name ?? "" })}
            </a>
          </Button>
        )}
      </div>
      <ul className="bg-card shadow-soft divide-border divide-y rounded-[20px]">
        {list.slice(0, 8).map((r) => {
          const isSent = sent.has(r.booking_id);
          return (
            <li key={r.booking_id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className={cn("truncate font-semibold", isSent && "text-muted-foreground")}>
                  {r.student?.name ?? "—"}
                </p>
                <p className="text-muted-foreground text-xs">
                  {r.days_left < 0
                    ? t("sa27.morning.late", { count: -r.days_left })
                    : r.days_left === 0
                      ? t("home.endsToday")
                      : t("home.endsIn", { count: r.days_left })}
                  {Number(r.balance_due) > 0 &&
                    ` · ${t("fees.dueShort", { amount: formatINR(Number(r.balance_due)) })}`}
                </p>
              </div>
              {r.student?.phone ? (
                <a
                  href={link(r)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => mark(r.booking_id)}
                  aria-label={t("fees.remind")}
                  className={cn(
                    "flex size-11 shrink-0 items-center justify-center rounded-full",
                    isSent
                      ? "bg-muted text-muted-foreground"
                      : "bg-[#25D366]/15 text-[#128C4A] dark:text-[#4ADE80]",
                  )}
                >
                  {isSent ? (
                    <Check className="size-5" aria-hidden />
                  ) : (
                    <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                  )}
                </a>
              ) : (
                <span className="text-muted-foreground text-[11px]">
                  {t("sa27.morning.noPhone")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
