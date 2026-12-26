import { createFileRoute } from "@tanstack/react-router";
import { Armchair, Plus, Settings } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AddSeatsDialog, SeatDetailsDialog } from "@/components/owner/SeatDialogs";
import { StudentAvatar } from "@/components/owner/StudentAvatar";
import { StudentTimer } from "@/components/owner/StudentTimer";
import { useStudentPhotoUrls } from "@/lib/student-photos";
import { todayIST } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { useActiveBookings, useSeats, useShifts } from "@/lib/branch-queries";
import {
  fullMask,
  isCurrent,
  seatPeople,
  seatState,
  type SeatRow,
  type ShiftBit,
} from "@/lib/seat-helpers";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/seats")({
  head: () => ({
    meta: [
      { title: "Seats | LibraryPro" },
      { name: "description", content: "See which seats are free or booked in each shift." },
      { property: "og:title", content: "Seats | LibraryPro" },
      { property: "og:description", content: "See which seats are free or booked in each shift." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const { branch, isOwner, limits, isLoading, isError, setSettingsOpen, viewAs } = useBranch();
  const shifts = useShifts(branch?.id);
  const seats = useSeats(branch?.id);
  const bookings = useActiveBookings(branch?.id);
  const [filter, setFilter] = useState<ShiftBit | "all">("all");
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<SeatRow | null>(null);
  const today = todayIST();
  const canEdit = isOwner && limits.writable;
  const soonDays = branch?.reminder_days ?? 5;

  const shiftList = shifts.data ?? [];
  const seatList = useMemo(() => seats.data ?? [], [seats.data]);
  const bookingList = useMemo(() => bookings.data ?? [], [bookings.data]);
  const dayMask = fullMask(shiftList);
  const photoStudents = useMemo(() => {
    const seen = new Map<
      string,
      { id: string; thumb_path: string | null; photo_path: string | null }
    >();
    for (const b of bookingList)
      if (b.student_id && b.student?.thumb_path)
        seen.set(b.student_id, {
          id: b.student_id,
          thumb_path: b.student.thumb_path,
          photo_path: b.student.photo_path ?? null,
        });
    return [...seen.values()];
  }, [bookingList]);
  const photos = useStudentPhotoUrls(photoStudents, "thumb");
  const activeFilter =
    filter !== "all" && !shiftList.some((s) => s.bit === filter) ? "all" : filter;

  const states = useMemo(
    () =>
      new Map(
        seatList.map((s) => [s.id, seatState(s.id, bookingList, activeFilter, dayMask, today)]),
      ),
    [seatList, bookingList, activeFilter, dayMask, today],
  );
  const bookedCount = [...states.values()].filter((s) => s.kind === "booked").length;
  const generalUsed = bookingList.filter(
    (b) =>
      b.seat_id === null &&
      isCurrent(b, today) &&
      (activeFilter === "all" || (b.slot_mask & activeFilter) !== 0),
  ).length;

  if (isLoading || (branch && seats.isLoading)) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-32" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-lg" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-lg" />
      </div>
    );
  }

  if (isError || seats.isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.seats")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">
          {branch ? t("seats.loadError") : t("seats.noBranch")}
        </p>
      </section>
    );
  }

  const stats = [
    ["seats.total", branch.total_seats],
    ["seats.bookedStat", bookedCount],
    ["seats.freeStat", Math.max(0, seatList.length - bookedCount)],
    ["seats.general", `${generalUsed}/${branch.general_seats}`],
  ] as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.seats")}</h1>
          <p className="text-muted-foreground mt-1 truncate text-sm">{branch.name}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon"
            className="size-11 rounded-full"
            aria-label={t("menu.settings")}
            onClick={() => setSettingsOpen(true)}
          >
            <Settings strokeWidth={1.75} aria-hidden />
          </Button>
          {canEdit && (
            <Button className="min-h-11 rounded-full px-5" onClick={() => setAdding(true)}>
              <Plus strokeWidth={1.75} aria-hidden />
              {t("seats.add")}
            </Button>
          )}
        </div>
      </div>

      {isOwner && !limits.writable && (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm">
          {viewAs ? t("setup.viewOnly") : t("setup.locked")}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="bg-card shadow-soft rounded-lg px-4 py-3">
            <dt className="text-muted-foreground text-xs">{t(label)}</dt>
            <dd className="mt-1 text-2xl font-bold tracking-tight">{value}</dd>
          </div>
        ))}
      </dl>

      {shiftList.length > 0 && (
        <div
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
          role="tablist"
          aria-label={t("shifts.title")}
        >
          {[
            { key: "all" as const, label: t("seats.allDay") },
            ...shiftList.map((s) => ({ key: s.bit, label: s.name })),
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeFilter === tab.key}
              onClick={() => setFilter(tab.key)}
              className={cn(
                "min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors",
                activeFilter === tab.key
                  ? "bg-primary text-primary-foreground"
                  : "bg-card shadow-soft text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {seatList.length === 0 ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-14 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Armchair className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("seats.empty")}</h2>
          <p className="text-muted-foreground mt-2 max-w-sm text-sm">{t("seats.emptyHelp")}</p>
          {canEdit && (
            <Button className="mt-6 min-h-11 rounded-full px-5" onClick={() => setAdding(true)}>
              <Plus strokeWidth={1.75} aria-hidden />
              {t("seats.add")}
            </Button>
          )}
        </section>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2">
          {seatList.map((seat) => {
            const st = states.get(seat.id);
            const booked = st?.kind === "booked" ? seatPeople(st.bookings) : [];
            const booking = booked[0];
            const name = booked.map((b) => b.student?.name ?? "").join(", ");
            const shown = booked.slice(0, 2);
            const more = booked.length - shown.length;
            return (
              <li key={seat.id}>
                <button
                  type="button"
                  onClick={() => setSelected(seat)}
                  aria-label={
                    booking
                      ? t("seats.tileBooked", { seat: seat.seat_no, name })
                      : t("seats.tileFree", { seat: seat.seat_no })
                  }
                  className={cn(
                    "flex aspect-square w-full flex-col items-center justify-center gap-0.5 rounded-2xl border p-1 text-center transition-colors",
                    booking
                      ? st?.kind === "booked" && st.partial
                        ? "border-primary/40 bg-primary/10"
                        : "bg-brand-gradient text-brand-foreground border-transparent"
                      : "bg-card border-border hover:border-emerald-500",
                  )}
                >
                  <span className="text-sm leading-none font-bold">{seat.seat_no}</span>
                  {booking ? (
                    <span className="flex items-start justify-center gap-1">
                      {shown.map((b) => (
                        <span key={b.id} className="flex flex-col items-center gap-0.5">
                          <StudentAvatar
                            name={b.student?.name ?? ""}
                            url={b.student_id ? photos.data?.[b.student_id] : null}
                            className={cn(
                              "ring-background/70 text-[10px] ring-2",
                              shown.length > 1 ? "size-7" : "size-8",
                            )}
                          />
                          <StudentTimer end={b.end_date} soonDays={soonDays} variant="tile" />
                        </span>
                      ))}
                      {more > 0 && (
                        <span className="self-center text-[10px] font-semibold">+{more}</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      {t("seats.free")}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <AddSeatsDialog
        open={adding}
        onOpenChange={setAdding}
        branchId={branch.id}
        seats={seatList}
        maxSeats={limits.max_seats}
      />
      <SeatDetailsDialog
        seat={selected}
        state={selected ? (states.get(selected.id) ?? null) : null}
        shifts={shiftList}
        today={today}
        canEdit={canEdit}
        branchId={branch.id}
        seats={seatList}
        bookings={bookingList}
        photos={photos.data}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}
