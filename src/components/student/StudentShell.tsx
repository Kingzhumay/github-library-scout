import { useState } from "react";
import {
  AlertTriangle,
  Armchair,
  CalendarCheck,
  CalendarX,
  Hand,
  LogOut,
  QrCode,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { StudentSeatTab } from "@/components/student/StudentSeatTab";
import type { LibraryState } from "@/lib/student-login-helpers";
import {
  STUDENT_TABS,
  loadStudentTab,
  saveStudentTab,
  tabOpen,
  visibleTab,
  type StudentTab,
} from "@/lib/student-tabs";

const ICONS: Record<StudentTab, LucideIcon> = {
  seat: Armchair,
  checkin: QrCode,
  attendance: CalendarCheck,
  leave: CalendarX,
  present: Hand,
};

type Props = {
  who: { name: string; library: string } | null;
  moved: boolean;
  /** 8.7b: suspended / expired → message on top, only Attendance stays open. */
  libraryState?: LibraryState;
  /** 9.1b: the student's branch → Seat tab shows its public seat map. */
  branchId?: string | null;
  onLogout: () => void | Promise<void>;
};

/**
 * Step 8.7a — what a logged-in student sees: header (name · library, logout) and the
 * allowed screens as bottom tabs. Each screen is a "coming soon" card until its step
 * (9 seat / booking, 10 check-in, 11 attendance / leave / "I was present").
 */
export function StudentShell({
  who,
  moved,
  libraryState = "live",
  branchId = null,
  onLogout,
}: Props) {
  const { t } = useTranslation();
  const [chosen, setTab] = useState<StudentTab>(() => loadStudentTab());
  const closed = libraryState !== "live";
  const tab = visibleTab(chosen, closed);
  const [busy, setBusy] = useState(false);
  const Icon = ICONS[tab];

  const choose = (next: StudentTab) => {
    if (!tabOpen(next, closed)) return;
    setTab(next);
    saveStudentTab(next);
  };

  return (
    <div className="bg-background flex min-h-dvh flex-col">
      <header className="bg-card shadow-soft sticky top-0 z-10 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3">
        <div className="mx-auto flex w-full max-w-md items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold" data-testid="student-name">
              {who?.name ?? t("x87.student")}
            </p>
            <p className="text-muted-foreground truncate text-xs" data-testid="student-library">
              {who?.library ?? "…"}
            </p>
          </div>
          <LanguageToggle />
          <button
            type="button"
            disabled={busy}
            aria-label={t("x82.login.logout")}
            className="bg-muted flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium disabled:opacity-60"
            onClick={async () => {
              setBusy(true);
              try {
                await onLogout();
              } finally {
                setBusy(false);
              }
            }}
          >
            <LogOut className="size-4" strokeWidth={1.75} aria-hidden />
            <span>{t("x82.login.logout")}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))]">
        {moved && (
          <p className="bg-muted mb-3 rounded-lg px-4 py-3 text-sm font-medium">{t("x84.moved")}</p>
        )}
        {closed && (
          <div
            role="alert"
            className="border-destructive/40 bg-destructive/10 mb-3 flex gap-3 rounded-lg border px-4 py-3 text-left"
          >
            <AlertTriangle
              className="text-destructive mt-0.5 size-5 shrink-0"
              strokeWidth={1.75}
              aria-hidden
            />
            <div className="grid gap-1">
              <p className="font-semibold">{t(`x87.closed.${libraryState}`)}</p>
              <p className="text-muted-foreground text-sm">{t("x87.closed.body")}</p>
            </div>
          </div>
        )}
        {tab === "seat" && branchId ? (
          <section
            role="tabpanel"
            aria-label={t("x87.tab.seat")}
            className="bg-card shadow-soft rounded-lg p-4"
          >
            <StudentSeatTab branchId={branchId} />
          </section>
        ) : (
          <section
            role="tabpanel"
            aria-label={t(`x87.tab.${tab}`)}
            className="bg-card shadow-soft grid justify-items-center gap-3 rounded-lg p-6 text-center"
          >
            <span className="bg-muted flex size-14 items-center justify-center rounded-full">
              <Icon className="size-7" strokeWidth={1.75} aria-hidden />
            </span>
            <h1 className="text-xl font-bold tracking-tight">{t(`x87.tab.${tab}`)}</h1>
            <p className="text-muted-foreground text-sm">{t(`x87.about.${tab}`)}</p>
            <p className="bg-muted rounded-full px-3 py-1 text-xs font-medium">{t("x87.soon")}</p>
          </section>
        )}
      </main>

      <nav
        role="tablist"
        aria-label={t("x87.nav")}
        className="bg-card fixed inset-x-0 bottom-0 z-10 border-t pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid w-full max-w-md grid-cols-5">
          {STUDENT_TABS.map((id) => {
            const TabIcon = ICONS[id];
            const active = id === tab;
            const open = tabOpen(id, closed);
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={!open}
                title={open ? undefined : t("x87.closed.off")}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight disabled:opacity-40 ${
                  active ? "text-primary font-semibold" : "text-muted-foreground"
                }`}
                onClick={() => choose(id)}
              >
                <TabIcon className="size-5" strokeWidth={1.75} aria-hidden />
                <span className="line-clamp-2 text-center">{t(`x87.tab.${id}`)}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
