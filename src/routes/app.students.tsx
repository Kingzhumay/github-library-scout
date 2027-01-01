import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { StudentFormDialog } from "@/components/owner/StudentFormDialog";
import { StudentDetailsDialog } from "@/components/owner/StudentDetailsDialog";
import { StudentPhoneChips } from "@/components/owner/StudentPhoneInfo";
import { useStudentPhones } from "@/lib/student-phones";
import { formatDate } from "@/lib/admin-data";
import { useBranch } from "@/lib/branch-context";
import { setupErrorCode } from "@/lib/seat-helpers";
import { photoErrorCode } from "@/lib/photo-helpers";
import { removeStudentForever, useStudentPhotoUrls } from "@/lib/student-photos";
import { ViewableAvatar } from "@/components/owner/StudentAvatar";
import {
  STUDENTS_PAGE_SIZE,
  canPermanentlyDeleteStudent,
  purgeDaysLeft,
  type StudentRow,
} from "@/lib/student-helpers";
import {
  useStudentMoney,
  useStudents,
  type StudentMoney,
  type StudentView,
} from "@/lib/student-queries";
import { useOwnerActions } from "@/components/owner/BookingDialogs";
import { StudentTimer } from "@/components/owner/StudentTimer";
import { ExportCsvButton } from "@/components/owner/ExportCsvButton";
import { formatINR } from "@/lib/booking-helpers";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/app/students")({
  head: () => ({
    meta: [
      { title: "Students | LibraryPro" },
      { name: "description", content: "Your library's students and their bookings." },
      { property: "og:title", content: "Students | LibraryPro" },
      { property: "og:description", content: "Your library's students and their bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type Confirm = { kind: "bin" | "forever"; student: StudentRow } | null;

function Page() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const { branch, limits, perms, isLoading, isError, viewAs, isOwner } = useBranch();
  const [view, setView] = useState<StudentView>("active");
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StudentRow | null>(null);
  const [viewing, setViewing] = useState<StudentRow | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [busy, setBusy] = useState(false);
  const students = useStudents(branch?.id, view, search, page, branch?.org_id);
  const canEdit = limits.on.students && perms.can_add_students;
  const photos = useStudentPhotoUrls(students.data?.rows ?? [], "thumb");
  const owner = useOwnerActions();
  // 8.4c: one small read per branch (5 min cache), not in the recycle bin.
  const phones = useStudentPhones(branch?.id, view !== "bin");
  const money = useStudentMoney(
    branch?.id,
    view === "bin" ? [] : (students.data?.rows ?? []).map((s) => s.id),
  );

  useEffect(() => {
    const id = setTimeout(() => {
      setSearch(input);
      setPage(0);
    }, 300);
    return () => clearTimeout(id);
  }, [input]);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["students", branch?.id] }),
      queryClient.invalidateQueries({ queryKey: ["purge-reminder"] }),
    ]);

  const run = async (
    action: (s: NonNullable<ReturnType<typeof getSupabase>>) => PromiseLike<{ error: unknown }>,
    okKey: string,
  ) => {
    const supabase = getSupabase();
    if (!supabase) {
      toast.error(t("setup.err.FAILED"));
      return;
    }
    setBusy(true);
    try {
      const { error } = await action(supabase);
      setBusy(false);
      if (error) {
        toast.error(t(`setup.err.${setupErrorCode(error)}`));
        return;
      }
      toast.success(t(okKey));
      setConfirm(null);
      await refresh();
    } catch (err) {
      showSaveError(err, () => void run(action, okKey));
    } finally {
      setBusy(false);
    }
  };

  const moveToBin = (s: StudentRow) =>
    run(
      (db) => db.from("students").update({ deleted_at: new Date().toISOString() }).eq("id", s.id),
      "students.binned",
    );
  const restore = (s: StudentRow) =>
    run(
      (db) => db.from("students").update({ deleted_at: null }).eq("id", s.id),
      "students.restored",
    );
  const deleteForever = async (s: StudentRow) => {
    if (!canPermanentlyDeleteStudent(s)) return;
    // Photos live in R2, so the server deletes them first, then the row.
    setBusy(true);
    try {
      await removeStudentForever(s.id);
      toast.success(t("students.deleted"));
      setConfirm(null);
      await refresh();
    } catch (err) {
      toast.error(t(`students.photoErr.${photoErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-11 rounded-full" />
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-[20px]" />
        ))}
      </div>
    );
  }

  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.students")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  const rows = students.data?.rows ?? [];
  const count = students.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / STUDENTS_PAGE_SIZE));
  const openAdd = () => {
    setEditing(null);
    setFormOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("nav.students")}</h1>
          <p className="text-muted-foreground mt-1 truncate text-sm">
            {branch.name} · {t("students.count", { count })}
          </p>
        </div>
        <div className="flex gap-2">
          {isOwner && view !== "bin" && (
            <ExportCsvButton kind="students" branchId={branch.id} studentStatus={view} />
          )}
          {canEdit && view !== "bin" && (
            <Button className="min-h-11 rounded-full px-5" onClick={openAdd}>
              <Plus strokeWidth={1.75} aria-hidden />
              {t("students.add")}
            </Button>
          )}
        </div>
      </div>

      {!limits.on.students && (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm">
          {viewAs ? t("setup.viewOnly") : t("setup.locked")}
        </p>
      )}

      <div className="relative">
        <Search
          className="text-muted-foreground pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2"
          strokeWidth={1.75}
          aria-hidden
        />
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t("students.search")}
          aria-label={t("students.search")}
          className="bg-card min-h-11 rounded-full pl-10"
        />
      </div>

      <div
        className="relative -mx-4 flex gap-2 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
      >
        {(["active", "left", "bin"] as const).map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => {
              setView(v);
              setPage(0);
            }}
            className={cn(
              "min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors",
              view === v
                ? "bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground hover:text-foreground border border-black/5 dark:border-white/10",
            )}
          >
            {t(`students.tab.${v}`)}
          </button>
        ))}
      </div>

      {students.data?.check === "missing" && (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm" role="status">
          <span className="font-semibold">{t("dbUpdate.title")}</span> ·{" "}
          {t("versionCache.needsSql")}
        </p>
      )}

      {view === "bin" && <p className="text-muted-foreground text-sm">{t("students.binHelp")}</p>}

      {students.isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 rounded-[20px]" />
          ))}
        </div>
      ) : students.isError ? (
        <p className="bg-card shadow-soft rounded-[20px] px-6 py-10 text-center text-sm">
          {t("students.loadError")}
        </p>
      ) : rows.length === 0 ? (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-[20px] px-6 py-14 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <Users className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">
            {search ? t("students.noMatch") : t(`students.empty.${view}`)}
          </h2>
          {canEdit && view === "active" && !search && (
            <Button className="mt-6 min-h-11 rounded-full px-5" onClick={openAdd}>
              <Plus strokeWidth={1.75} aria-hidden />
              {t("students.add")}
            </Button>
          )}
        </section>
      ) : (
        <ul className="space-y-3">
          {rows.map((s) => (
            <li
              key={s.id}
              className="bg-card shadow-soft flex items-center gap-3 rounded-[20px] px-4 py-3"
            >
              {/* 30 Dec: at most 2 buttons on the right (Call + ⋮ menu with View / Edit /
                  Move to bin), so name + chips keep their width on phones, like the read-only view. */}
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <ViewableAvatar name={s.name} url={photos.data?.[s.id]} student={s} />
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer rounded-xl text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => setViewing(s)}
                  aria-label={t("x26.student.open", { name: s.name })}
                >
                  <p className="truncate font-semibold">{s.name}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    {[
                      s.target_exam,
                      t("students.joinedOn", { date: formatDate(s.joined_on, i18n.language) }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {money.data?.[s.id] && <MoneyChips m={money.data[s.id]!} />}
                  {view !== "bin" &&
                    (phones.data?.map[s.id]?.shared || phones.data?.map[s.id]?.changedOn) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        <StudentPhoneChips info={phones.data.map[s.id]} />
                      </div>
                    )}
                  {s.deleted_at && (
                    <p className="text-destructive text-xs">
                      {t("students.purgeIn", { days: purgeDaysLeft(s.deleted_at) })}
                    </p>
                  )}
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {s.phone && view !== "bin" && (
                  <Button asChild variant="ghost" size="icon" className="size-11 rounded-full">
                    <a href={`tel:+91${s.phone}`} aria-label={t("students.call", { name: s.name })}>
                      <Phone strokeWidth={1.75} aria-hidden />
                    </a>
                  </Button>
                )}
                {canEdit && view !== "bin" ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-11 rounded-full"
                        aria-label={t("students.more", { name: s.name })}
                      >
                        <MoreVertical strokeWidth={1.75} aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={6}
                      className="shadow-pill w-52 rounded-lg border-0 p-2"
                    >
                      <DropdownMenuItem
                        className="min-h-11 rounded-xl text-[15px]"
                        onSelect={() => setViewing(s)}
                      >
                        <Eye strokeWidth={1.75} aria-hidden />
                        {t("x26.student.view")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="min-h-11 rounded-xl text-[15px]"
                        onSelect={() => {
                          setEditing(s);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil strokeWidth={1.75} aria-hidden />
                        {t("students.edit")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="text-destructive focus:text-destructive min-h-11 rounded-xl text-[15px]"
                        onSelect={() => setConfirm({ kind: "bin", student: s })}
                      >
                        <Trash2 strokeWidth={1.75} aria-hidden />
                        {t("students.moveToBin")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : view !== "bin" ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 rounded-full"
                    aria-label={t("x26.student.view")}
                    onClick={() => setViewing(s)}
                  >
                    <Eye strokeWidth={1.75} aria-hidden />
                  </Button>
                ) : null}
                {canEdit && view === "bin" && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11 rounded-full"
                      aria-label={t("students.restore")}
                      disabled={busy}
                      onClick={() => restore(s)}
                    >
                      <RotateCcw strokeWidth={1.75} aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive size-11 rounded-full"
                      aria-label={t("students.deleteForever")}
                      onClick={() => setConfirm({ kind: "forever", student: s })}
                    >
                      <Trash2 strokeWidth={1.75} aria-hidden />
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            {t("students.prev")}
          </Button>
          <span className="text-muted-foreground text-sm">
            {t("students.page", { page: page + 1, pages })}
          </span>
          <Button
            variant="outline"
            className="min-h-11 rounded-full"
            disabled={page + 1 >= pages}
            onClick={() => setPage((p) => p + 1)}
          >
            {t("students.next")}
          </Button>
        </div>
      )}

      <StudentDetailsDialog
        student={viewing}
        photoUrl={viewing ? photos.data?.[viewing.id] : undefined}
        money={viewing ? money.data?.[viewing.id] : undefined}
        soonDays={branch.reminder_days ?? 5}
        canEdit={canEdit}
        library={branch.name}
        phoneInfo={viewing ? phones.data?.map[viewing.id] : undefined}
        branchId={branch.id}
        onOpenChange={(o) => !o && setViewing(null)}
        onEdit={(st) => {
          setEditing(st);
          setFormOpen(true);
        }}
      />

      <StudentFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        branchId={branch.id}
        student={editing}
        offerBooking={!editing}
        onCreated={(st, bookNow) => {
          setFormOpen(false);
          if (bookNow) owner.openBooking(undefined, st);
        }}
      />

      <Dialog open={!!confirm} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <DialogContent className={dialogClass}>
          <DialogHeader>
            <DialogTitle>
              {confirm?.kind === "forever" ? t("students.foreverTitle") : t("students.binTitle")}
            </DialogTitle>
            <DialogDescription>
              {confirm?.kind === "forever"
                ? t("students.foreverHelp", { name: confirm.student.name })
                : t("students.binConfirm", { name: confirm?.student.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              {t("students.cancel")}
            </Button>
            <Button
              variant="destructive"
              className="min-h-11 rounded-full"
              disabled={busy}
              onClick={() =>
                confirm &&
                (confirm.kind === "forever"
                  ? deleteForever(confirm.student)
                  : moveToBin(confirm.student))
              }
            >
              {confirm?.kind === "forever" ? t("students.deleteForever") : t("students.moveToBin")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Paid so far, still due, seat, locker and valid-till for one student. */
function MoneyChips({ m }: { m: StudentMoney }) {
  const { t, i18n } = useTranslation();
  const soonDays = useBranch().branch?.reminder_days ?? 5;
  const chip = "rounded-full px-2 py-0.5 text-[11px] font-medium";
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      <span className={cn(chip, "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400")}>
        {t("students.money.paid", { amount: formatINR(m.paid) })}
      </span>
      {m.due > 0 && (
        <span className={cn(chip, "bg-amber-500/15 text-amber-700 dark:text-amber-400")}>
          {t("students.money.due", { amount: formatINR(m.due) })}
        </span>
      )}
      {m.seat && (
        <span className={cn(chip, "bg-muted")}>{t("seats.seatTitle", { seat: m.seat })}</span>
      )}
      {m.locker > 0 && (
        <span className={cn(chip, "bg-sky-500/10 text-sky-700 dark:text-sky-400")}>
          {t("students.money.locker", { amount: formatINR(m.locker) })}
        </span>
      )}
      {m.till && <StudentTimer end={m.till} soonDays={soonDays} />}
      {m.till && (
        <span className={cn(chip, "bg-muted")}>
          {t("students.money.till", { date: formatDate(m.till, i18n.language) })}
        </span>
      )}
    </div>
  );
}
