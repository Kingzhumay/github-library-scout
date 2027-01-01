import { WaitlistNudge } from "@/components/owner/Waitlist";
import { createFileRoute } from "@tanstack/react-router";
import { Armchair, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AddSeatsDialog, SeatDetailsDialog } from "@/components/owner/SeatDialogs";
import { SeatCard } from "@/components/owner/SeatCard";
import { useStudentPhotoUrls } from "@/lib/student-photos";
import { todayIST } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { useActiveBookings, useSeatDues, useSeats, useShifts } from "@/lib/branch-queries";
import {
  duesStatus,
  fullMask,
  isCurrent,
  seatMatches,
  seatPeople,
  seatState,
  type DuesFilter,
  type OccupancyFilter,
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
  const dues = useSeatDues(branch?.id);
  const [filter, setFilter] = useState<ShiftBit | "all">("all");
  const [occFilter, setOccFilter] = useState<OccupancyFilter>("all");
  const [duesFilter, setDuesFilter] = useState<DuesFilter>("all");
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<SeatRow | null>(null);
  const today = todayIST();
  const canEdit = isOwner && limits.on.setup;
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

  const studentCount = new Set(
    bookingList.filter((b) => isCurrent(b, today)).map((b) => b.student_id ?? b.id),
  ).size;
  const stats = [
    ["seats.filled", bookedCount, "text-primary"],
    [
      "seats.vacantStat",
      Math.max(0, seatList.length - bookedCount),
      "text-emerald-600 dark:text-emerald-400",
    ],
    ["seats.studentsStat", studentCount, "text-orange-500"],
    ["seats.seatsStat", branch.total_seats, "text-foreground"],
  ] as const;
  const dueMap = dues.data ?? {};
  const visibleSeats = seatList.filter((seat) => {
    const st = states.get(seat.id);
    const people = st?.kind === "booked" ? seatPeople(st.bookings) : [];
    return seatMatches(
      people.length > 0,
      people.map((b) => duesStatus(dueMap[b.id])),
      occFilter,
      duesFilter,
    );
  });

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-4 gap-2">
        {stats.map(([label, value, tone]) => (
          <div
            key={label}
            className="bg-card shadow-soft flex flex-col items-center rounded-2xl px-1 py-3"
          >
            <dd className={cn("text-2xl leading-none font-bold tabular-nums", tone)}>{value}</dd>
            <dt className="text-muted-foreground mt-1.5 text-[10px] font-semibold tracking-wider uppercase">
              {t(label)}
            </dt>
          </div>
        ))}
      </dl>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label={t("seats.editBranch")}
          className="bg-primary text-primary-foreground shadow-glow flex min-h-12 max-w-full items-center gap-2 rounded-2xl px-5 text-[15px] font-bold tracking-wide uppercase"
        >
          <span className="truncate">{branch.name}</span>
          <Pencil className="size-4 shrink-0" strokeWidth={2} aria-hidden />
        </button>
        <span className="ml-auto">
          <WaitlistNudge compact />
        </span>
        {branch.general_seats > 0 && (
          <span className="text-muted-foreground text-xs">
            {t("seats.general")}: {generalUsed}/{branch.general_seats}
          </span>
        )}
      </div>

      {isOwner && !limits.on.setup && (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm">
          {viewAs ? t("setup.viewOnly") : t("setup.locked")}
        </p>
      )}

      <div className="space-y-2">
        {shiftList.length > 0 && (
          <ChipRow
            label={t("seats.shiftRow")}
            value={activeFilter}
            onChange={setFilter}
            options={[
              { key: "all" as const, label: t("seats.all") },
              ...shiftList.map((s) => ({ key: s.bit, label: s.name })),
            ]}
          />
        )}
        <ChipRow
          label={t("seats.statusRow")}
          value={occFilter}
          onChange={setOccFilter}
          options={[
            { key: "all", label: t("seats.all") },
            { key: "vacant", label: t("seats.vacantStat") },
            { key: "occupied", label: t("seats.occupied") },
          ]}
        />
        <ChipRow
          label={t("seats.duesRow")}
          value={duesFilter}
          onChange={setDuesFilter}
          options={[
            { key: "all", label: t("seats.all") },
            { key: "paid", label: t("seats.paid") },
            { key: "unpaid", label: t("seats.unpaid") },
            { key: "trial", label: t("seats.trial") },
          ]}
        />
      </div>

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
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {canEdit && (
            <li>
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="border-border text-muted-foreground hover:border-primary hover:text-primary flex h-full min-h-44 w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-3 text-center"
              >
                <span className="bg-muted flex size-12 items-center justify-center rounded-full">
                  <Plus className="size-6" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="text-foreground/80 text-xs font-bold tracking-wide uppercase">
                  {t("seats.addMore", { name: branch.name })}
                </span>
              </button>
            </li>
          )}
          {visibleSeats.map((seat) => {
            const st = states.get(seat.id);
            const booked = st?.kind === "booked" ? seatPeople(st.bookings) : [];
            const name = booked.map((b) => b.student?.name ?? "").join(", ");
            return (
              <li key={seat.id}>
                <SeatCard
                  seatNo={seat.seat_no}
                  people={booked}
                  dues={dueMap}
                  shifts={shiftList}
                  photos={photos.data}
                  soonDays={soonDays}
                  label={
                    booked.length
                      ? t("seats.tileBooked", { seat: seat.seat_no, name })
                      : t("seats.tileFree", { seat: seat.seat_no })
                  }
                  onClick={() => setSelected(seat)}
                />
              </li>
            );
          })}
        </ul>
      )}
      {seatList.length > 0 && visibleSeats.length === 0 && (
        <p className="text-muted-foreground py-6 text-center text-sm">{t("seats.noMatch")}</p>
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

function ChipRow<K extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: K;
  onChange: (k: K) => void;
  options: { key: K; label: string }[];
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-muted-foreground w-14 shrink-0 text-[11px] font-bold tracking-wider uppercase">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-label={label}
        className="lp-chip-scroll relative -mr-4 flex min-w-0 flex-1 gap-2 overflow-x-auto pr-4 pl-0.5"
      >
        {options.map((o) => (
          <button
            key={String(o.key)}
            type="button"
            role="radio"
            aria-checked={value === o.key}
            onClick={() => onChange(o.key)}
            className={cn(
              "min-h-10 shrink-0 rounded-xl px-4 text-[13px] font-bold tracking-wide uppercase transition-colors",
              value === o.key
                ? "bg-primary text-primary-foreground border border-transparent"
                : "bg-card text-muted-foreground hover:text-foreground border border-black/5 dark:border-white/10",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
