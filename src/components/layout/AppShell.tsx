import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Eye, LogOut, Plus, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { stopViewAs } from "@/lib/view-as";
import { useTranslation } from "react-i18next";
import {
  ADMIN_ACTIONS,
  adminTabs,
  OWNER_ACTIONS,
  OWNER_TABS,
  isActivePath,
  ownerTabs,
  type Role,
} from "@/lib/nav";
import { cn } from "@/lib/utils";
import { readJoinPrefill } from "@/lib/referral-helpers";
import { AppHeader } from "./AppHeader";
import { Logo } from "./Logo";
import { PillNav } from "./PillNav";
import { QuickActionsSheet } from "./QuickActionsSheet";
import { LibraryDialog, LibraryFormContext } from "./LibraryDialog";
import { BranchProvider, useBranch } from "@/lib/branch-context";
import { useAttentionCount } from "@/lib/booking-queries";
import { usePendingPaymentCount } from "@/lib/payreq-queries";
import { pendingBadge } from "@/lib/payreq-helpers";
import { OwnerActionsProvider, useOwnerActions } from "@/components/owner/BookingDialogs";
import { BranchSettingsDialog } from "@/components/owner/BranchSettingsDialog";
import { PlanBanner } from "@/components/owner/HomeDialogs";
import { PurgeReminderBanner } from "@/components/owner/PurgeReminder";
import { useAutoPurge, usePurgeReminder } from "@/lib/purge-queries";
import { signOut } from "@/lib/auth";
import { usePlatformAccent } from "@/lib/platform-settings";
import { Button } from "@/components/ui/button";
import { useLiveSync } from "@/lib/live-sync";
import { WaitlistHost } from "@/components/owner/Waitlist";
import { OfflineFeesPill } from "@/components/owner/OfflineFeesPill";
import { useOutboxSync } from "@/lib/offline-fees";
import { PullToRefresh } from "./RefreshControls";
import { OfflineBar } from "./OfflineBar";

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  if (role === "admin") return <Shell role={role}>{children}</Shell>;
  return (
    <BranchProvider>
      <OwnerActionsProvider>
        <Shell role={role}>{children}</Shell>
        <WaitlistHost />
      </OwnerActionsProvider>
      <BranchSettingsDialog />
    </BranchProvider>
  );
}

function Shell({ role, children }: { role: Role; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const pathname = useLocation({ select: (l) => l.pathname });
  const navigate = useNavigate();
  const admin = role === "admin";
  const { branch, perms, isOwner, viewAs, limits, limitsReady } = useBranch();
  const libraryDeleted = !admin && !viewAs && limits.deleted;
  const queryClient = useQueryClient();
  const owner = useOwnerActions();
  const attention = useAttentionCount(admin ? undefined : branch?.id);
  const pendingPayments = usePendingPaymentCount(admin);
  usePlatformAccent();
  // 27 Dec: fee entries saved while offline go up as soon as the net is back.
  useOutboxSync();
  // Step 6.4: fresh screens with the version check (no Realtime, no polling). 30 Dec: also
  // while Super Admin views a library, so the view never shows an old empty list.
  useLiveSync({
    admin,
    orgId: branch?.org_id,
    pathname,
    locked: !admin && !viewAs && limitsReady && !libraryDeleted ? !limits.writable : null,
    pendingCount: admin ? (pendingPayments.data ?? null) : null,
    enabled: admin || (!!branch && !libraryDeleted),
  });
  // Step 14B: 30-day recycle-bin purge + owner reminder 10/5/2 days before.
  useAutoPurge(admin || (!!branch && !libraryDeleted));
  const purge = usePurgeReminder(branch?.org_id, !admin && isOwner && !libraryDeleted);
  // Referral WhatsApp link (/admin?join=1&...) opens Add library already filled (Step 13E-2).
  useEffect(() => {
    if (admin && readJoinPrefill(window.location.search)) setLibraryOpen(true);
  }, [admin]);
  const tabs = admin
    ? adminTabs(pendingBadge(pendingPayments.data))
    : isOwner
      ? attention.data
        ? ownerTabs(attention.data)
        : OWNER_TABS
      : ownerTabs(attention.data ?? 0, {
          seats: perms.can_view_seats,
          fees: perms.can_collect_fees,
          analytics: perms.can_view_analytics,
        });
  const actions = admin
    ? ADMIN_ACTIONS
    : OWNER_ACTIONS.filter(
        (a) =>
          !(a.labelKey === "actions.collectFee" && !perms.can_collect_fees) &&
          !(a.labelKey === "actions.newBooking" && !perms.can_add_students) &&
          !(a.labelKey === "actions.addStudent" && !perms.can_add_students),
      );

  return (
    <LibraryFormContext.Provider value={() => setLibraryOpen(true)}>
      <div className="bg-background min-h-dvh">
        {admin ? (
          <aside className="bg-sidebar text-sidebar-foreground shadow-soft fixed inset-y-0 left-0 z-40 hidden w-64 flex-col gap-6 p-5 lg:flex">
            <Logo />
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              className="bg-brand-gradient text-brand-foreground shadow-glow flex min-h-12 items-center justify-center gap-2 rounded-full text-[15px] font-semibold"
            >
              <Plus className="size-5" strokeWidth={2.25} aria-hidden />
              {t("actions.addLibrary")}
            </button>
            <nav aria-label="Sidebar" className="grid gap-1">
              {tabs.map((item) => {
                const active = isActivePath(pathname, item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    activeOptions={{ exact: true }}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-full px-4 text-[15px] transition-colors duration-200",
                      active
                        ? "bg-sidebar-accent text-foreground font-semibold"
                        : "text-muted-foreground hover:text-foreground font-medium",
                    )}
                  >
                    <item.icon
                      className="size-5"
                      strokeWidth={1.75}
                      fill={active ? "currentColor" : "none"}
                      aria-hidden
                    />
                    <span className="flex-1">{t(item.labelKey)}</span>
                    {item.badge ? (
                      <span className="bg-destructive text-destructive-foreground flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-bold">
                        {item.badge}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
          </aside>
        ) : null}

        <div className={admin ? "lg:pl-64" : undefined}>
          {/* 30 Dec: "Viewing … read only" bar sticks with the header on every page and scroll. */}
          <div className="sticky top-0 z-30">
            {viewAs && (
              <div className="bg-primary text-primary-foreground flex flex-wrap items-center justify-center gap-3 px-4 py-2 text-sm">
                <Eye className="size-4" strokeWidth={1.75} aria-hidden />
                <span>{t("viewAs.banner", { name: viewAs.name })}</span>
                <button
                  type="button"
                  className="rounded-full bg-white/20 px-3 py-1 font-semibold"
                  onClick={() => {
                    stopViewAs();
                    queryClient.clear();
                    void navigate({ to: "/admin" });
                  }}
                >
                  {t("viewAs.exit")}
                </button>
              </div>
            )}
            <AppHeader role={role} />
            {/* Step 6.6a: "Offline, last updated 4:05 PM" while there is no internet. */}
            <OfflineBar />
          </div>
          {/* Step 6.5: pull down at the top of any screen = refresh what is on screen. */}
          {!libraryDeleted && <PullToRefresh />}
          <main
            className={cn(
              "mx-auto max-w-3xl px-4 pt-4 pb-[170px]",
              // Super admin on a laptop: use the space next to the sidebar so the
              // 3-column library cards and the income table aren't squeezed.
              admin && "lg:max-w-6xl lg:px-8 lg:pb-10",
            )}
          >
            {libraryDeleted ? (
              <section
                className="bg-card shadow-soft flex flex-col items-center rounded-lg px-6 py-16 text-center"
                aria-labelledby="library-deleted"
              >
                <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
                  <Trash2 className="text-destructive size-7" strokeWidth={1.75} aria-hidden />
                </div>
                <h1 id="library-deleted" className="text-lg font-semibold">
                  {t("libraryDelete.ownerTitle")}
                </h1>
                <p className="text-muted-foreground mt-2 max-w-sm text-sm leading-relaxed">
                  {t("libraryDelete.ownerHelp")}
                </p>
                <Button
                  variant="outline"
                  className="mt-6 min-h-11 rounded-full px-5"
                  onClick={() =>
                    void signOut().then(() => navigate({ to: "/login", replace: true }))
                  }
                >
                  <LogOut strokeWidth={1.75} aria-hidden />
                  {t("libraryDelete.signOut")}
                </Button>
              </section>
            ) : (
              <>
                {!admin && (
                  <div className="mb-4 empty:hidden">
                    <PlanBanner only="expired" />
                  </div>
                )}
                {!admin && (
                  <div className="mb-4 empty:hidden">
                    <OfflineFeesPill branchId={branch?.id} />
                  </div>
                )}
                {purge.reminder && !purge.dismissed && pathname !== "/app/backup" && (
                  <div className="mb-4">
                    <PurgeReminderBanner reminder={purge.reminder} onLater={purge.dismiss} />
                  </div>
                )}
                {children}
              </>
            )}
          </main>
        </div>

        {!libraryDeleted && (
          <PillNav
            items={tabs}
            open={open}
            onToggle={() => setOpen((v) => !v)}
            className={admin ? "lg:hidden" : undefined}
          />
        )}
        <QuickActionsSheet
          open={open}
          onOpenChange={setOpen}
          actions={actions}
          onAction={(key) => {
            if (admin && key === "actions.addLibrary") {
              setLibraryOpen(true);
              return true;
            }
            if (admin) return false;
            if (key === "actions.collectFee") owner.openPayment();
            else if (key === "actions.addStudent") owner.openAddStudent();
            else if (key === "actions.newBooking") owner.openBooking();
            else if (key === "actions.sendReminders") void navigate({ to: "/app/messages" });
            else return false;
            return true;
          }}
        />
        {admin && <LibraryDialog open={libraryOpen} onOpenChange={setLibraryOpen} />}
      </div>
    </LibraryFormContext.Provider>
  );
}
