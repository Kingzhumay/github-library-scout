import { AlertCircle, CheckCircle2, Clock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StudentAvatar } from "@/components/owner/StudentAvatar";
import type { SeatDue } from "@/lib/branch-queries";
import { expiryLeft, useNowMinute } from "@/lib/expiry-timer";
import { duesStatus, shiftLabel, type BookingRow, type ShiftRow } from "@/lib/seat-helpers";
import { cn } from "@/lib/utils";

/** Top-right badge: ✓ PAID (green), ! <time left> (red, fee due or seat time over), TRIAL. */
function StatusBadge({
  booking,
  due,
  soonDays,
}: {
  booking: BookingRow;
  due: SeatDue | undefined;
  soonDays: number;
}) {
  const { t } = useTranslation();
  const left = expiryLeft(booking.end_date, useNowMinute(), soonDays);
  const status = duesStatus(due);
  const time =
    left.unit === "expired" ? t("timer.over") : t(`timer.${left.unit}`, { count: left.count });
  const long =
    left.unit === "expired" ? t("expiry.expired") : t(`expiry.${left.unit}`, { count: left.count });

  if (status === "unpaid" || left.tone === "expired")
    return (
      <span
        aria-label={`${t("seats.unpaid")} · ${long}`}
        className="text-destructive flex items-center gap-0.5 text-[11px] font-bold tabular-nums"
      >
        <AlertCircle className="size-3.5" strokeWidth={2.5} aria-hidden />
        {time}
      </span>
    );
  if (status === "trial")
    return (
      <span className="flex items-center gap-0.5 text-[11px] font-bold text-amber-600 uppercase dark:text-amber-400">
        <Clock className="size-3.5" strokeWidth={2.5} aria-hidden />
        {t("seats.trial")}
      </span>
    );
  return (
    <span
      aria-label={`${t("seats.paid")} · ${long}`}
      className={cn(
        "flex items-center gap-0.5 text-[11px] font-bold tabular-nums",
        left.tone === "soon"
          ? "text-amber-600 dark:text-amber-400"
          : "text-emerald-600 uppercase dark:text-emerald-400",
      )}
    >
      <CheckCircle2 className="size-3.5" strokeWidth={2.5} aria-hidden />
      {left.tone === "soon" ? time : t("seats.paid")}
    </span>
  );
}

/** One seat card on the Seats page: number, fee status, photo with a gold ring, name, shift. */
export function SeatCard({
  seatNo,
  people,
  dues,
  shifts,
  photos,
  soonDays,
  label,
  onClick,
}: {
  seatNo: string;
  people: BookingRow[];
  dues: Record<string, SeatDue>;
  shifts: ShiftRow[];
  photos: Record<string, string | null> | undefined;
  soonDays: number;
  label: string;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const occupied = people.length > 0;
  const shown = people.slice(0, 2);
  const more = people.length - shown.length;
  const first = people[0];
  const shiftText = (mask: number) => {
    const l = shiftLabel(mask, shifts);
    return l === "full" ? t("seats.fullDay") : l;
  };
  const shiftChip = first
    ? [...new Set(people.map((p) => shiftText(p.slot_mask)).filter(Boolean))].join(" · ")
    : "";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "bg-card flex h-full min-h-44 w-full flex-col rounded-2xl border p-3 text-center transition-colors",
        occupied ? "border-border shadow-soft" : "border-border/70 hover:border-emerald-500",
      )}
    >
      <span className="flex w-full items-center justify-between gap-1">
        <span className="flex items-center gap-1.5 text-sm font-bold">
          <span
            className={cn("size-2 rounded-full", occupied ? "bg-primary" : "bg-emerald-500")}
            aria-hidden
          />
          {seatNo}
        </span>
        {first ? (
          <StatusBadge booking={first} due={dues[first.id]} soonDays={soonDays} />
        ) : (
          <span className="text-[11px] font-bold text-emerald-600 uppercase dark:text-emerald-400">
            {t("seats.vacantStat")}
          </span>
        )}
      </span>

      <span className="flex flex-1 flex-col items-center justify-center gap-2 py-2">
        {occupied ? (
          <>
            <span className="flex items-center justify-center -space-x-2">
              {shown.map((b) => (
                <StudentAvatar
                  key={b.id}
                  name={b.student?.name ?? ""}
                  url={b.student_id ? photos?.[b.student_id] : null}
                  className={cn(
                    "ring-2 ring-amber-400 ring-offset-2 ring-offset-card",
                    shown.length > 1 ? "size-12 text-sm" : "size-14 text-lg",
                  )}
                />
              ))}
              {more > 0 && (
                <span className="bg-muted ring-card relative flex size-9 items-center justify-center rounded-full text-xs font-bold ring-2">
                  +{more}
                </span>
              )}
            </span>
            <span className="w-full truncate text-[13px] font-bold tracking-wide uppercase">
              {shown.map((b) => (b.student?.name ?? "").split(" ")[0]).join(" / ")}
            </span>
            {shiftChip && (
              <span className="border-border text-muted-foreground max-w-full truncate rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase">
                {shiftChip}
              </span>
            )}
          </>
        ) : (
          <span className="border-border flex size-14 items-center justify-center rounded-full border-2 border-dashed">
            <span className="text-muted-foreground text-[10px] font-semibold uppercase">
              {t("seats.free")}
            </span>
          </span>
        )}
      </span>
    </button>
  );
}
