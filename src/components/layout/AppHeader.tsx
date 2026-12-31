import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { APP_VERSION, MAKER } from "@/lib/app-info";
import { setIconBadge } from "@/lib/app-badge";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Archive,
  BarChart3,
  Bell,
  ChevronDown,
  CalendarClock,
  CreditCard,
  Gift,
  CircleHelp,
  Download,
  Languages,
  LogOut,
  Megaphone,
  Moon,
  Volume2,
  VolumeX,
  Receipt,
  RefreshCw,
  Settings,
  Sun,
  User,
  UserCog,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LANGUAGES, setLanguage, type LanguageCode } from "@/lib/i18n";
import type { Role } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { isDark, setDark } from "@/lib/theme";
import { playTone, setSoundsOn, soundsOn } from "@/lib/sounds";
import { ThemePicker } from "@/components/settings/ThemePicker";
import { signOut } from "@/lib/auth";
import { useBranch } from "@/lib/branch-context";
import { Logo } from "./Logo";
import { ExpiryTimer } from "./ExpiryTimer";
import { useMyOrgLogo } from "@/lib/org-logo";
import { AnnouncementsSheet, useUnreadAnnouncements } from "./AnnouncementsSheet";
import { HelpDialog } from "@/components/owner/HelpDialog";
import { useInstallAction } from "./InstallApp";
import { usePurgeReminder } from "@/lib/purge-queries";
import { RefreshButton } from "./RefreshControls";
import { useRefreshNow } from "@/lib/use-refresh-now";

const MENU = [
  { key: "menu.analytics", icon: BarChart3 },
  { key: "menu.expenses", icon: Receipt },
  { key: "menu.announcements", icon: Megaphone },
  { key: "menu.backup", icon: Archive },
  { key: "menu.settings", icon: Settings },
  { key: "menu.plans", icon: CalendarClock },
  { key: "menu.subscription", icon: CreditCard },
  { key: "menu.referrals", icon: Gift },
  { key: "menu.staff", icon: UserCog },
] as const;

const itemClass = "min-h-11 gap-3 rounded-xl px-3 text-[15px]";

export function AppHeader({ role }: { role: Role }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [dark, setDarkState] = useState(false);
  const [sound, setSoundState] = useState(true);
  useEffect(() => {
    setDarkState(isDark());
    setSoundState(soundsOn());
  }, []);

  const { branches, branch, setBranchId, setSettingsOpen, isOwner, perms, limits, limitsReady } =
    useBranch();
  const orgLogo = useMyOrgLogo(role !== "admin" ? branch?.org_id : null);
  const menu = MENU.filter((m) => {
    // Super Admin: Analytics and Announcements are already in the bottom bar / sidebar;
    // Plans & shifts, Subscription and Staff are owner-only tools.
    if (role === "admin")
      return ![
        "menu.staff",
        "menu.analytics",
        "menu.announcements",
        "menu.plans",
        "menu.subscription",
      ].includes(m.key);
    if (
      m.key === "menu.staff" ||
      m.key === "menu.plans" ||
      m.key === "menu.subscription" ||
      m.key === "menu.referrals"
    )
      return isOwner;
    if (m.key === "menu.expenses") return perms.can_view_expenses;
    if (m.key === "menu.analytics") return perms.can_view_analytics;
    if (m.key === "menu.settings" || m.key === "menu.backup") return isOwner;
    return true;
  });

  const soon = (label: string) => toast(label, { description: t("common.comingSoon") });
  const branchName = branch?.name ?? t("auth.loading");
  const orgId = role === "owner" ? branch?.org_id : undefined;
  const { unread: unreadNews, query: newsQuery } = useUnreadAnnouncements(orgId);
  const purge = usePurgeReminder(orgId, role === "owner" && isOwner);
  const unread = unreadNews + (purge.reminder && !purge.dismissed ? 1 : 0);
  // Unread badge (31 Dec 2026): the app icon shows the same number as the bell. Only once the
  // list is loaded (never a false 0 while loading); no extra call, it reuses the bell's data.
  // Super Admin / no library: opening the app counts as seen, so the icon clears.
  const badgeReady = !orgId || newsQuery.isSuccess;
  useEffect(() => {
    if (badgeReady) void setIconBadge(unread);
  }, [badgeReady, unread]);
  const [feedOpen, setFeedOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const install = useInstallAction();
  // Step 6.5: load what is on screen again now (phones also have pull-down).
  const refresh = useRefreshNow();
  const openFeed = () =>
    role === "admin" ? void navigate({ to: "/admin/announce" }) : setFeedOpen(true);

  return (
    <header className="bg-background/80 sticky top-0 z-30 backdrop-blur-xl">
      <div
        className={cn(
          "mx-auto flex h-16 max-w-3xl items-center gap-2 px-4 max-sm:gap-1.5 pt-[env(safe-area-inset-top)]",
          role === "admin" && "lg:max-w-6xl lg:px-8",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {orgLogo.data ? (
            <img
              src={orgLogo.data}
              alt={t("orgLogo.alt")}
              className="bg-muted size-11 shrink-0 rounded-full object-cover"
            />
          ) : (
            <Logo showName={false} className={role === "admin" ? "lg:hidden" : undefined} />
          )}
          {role === "owner" ? (
            branches.length > 1 ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={t("header.switchBranch")}
                  className="bg-card shadow-soft flex min-h-11 min-w-0 items-center gap-1.5 rounded-full pr-3 pl-4 text-sm font-semibold outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <span className="truncate">{branchName}</span>
                  <ChevronDown
                    className="text-muted-foreground size-4 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  sideOffset={8}
                  className="shadow-pill w-60 rounded-lg border-0 p-2"
                >
                  <DropdownMenuRadioGroup value={branch?.id ?? ""} onValueChange={setBranchId}>
                    {branches.map((b) => (
                      <DropdownMenuRadioItem
                        key={b.id}
                        value={b.id}
                        className="min-h-11 rounded-xl text-[15px]"
                      >
                        {b.name}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className="bg-card shadow-soft flex min-h-11 min-w-0 items-center rounded-full px-4 text-sm font-semibold">
                <span className="truncate">{branchName}</span>
              </span>
            )
          ) : (
            <span className="truncate text-base font-bold tracking-tight">
              {t("header.superAdmin")}
            </span>
          )}
        </div>

        {role === "owner" && limitsReady && (
          <ExpiryTimer expiry={limits.plan_expiry} compact className="max-[360px]:px-2" />
        )}

        <RefreshButton className="max-sm:size-10" />

        <button
          type="button"
          aria-label={t("header.notifications", { count: unread })}
          onClick={openFeed}
          className="bg-card shadow-soft relative flex size-11 shrink-0 items-center justify-center rounded-full max-sm:size-10"
        >
          <Bell className="size-5" strokeWidth={1.75} aria-hidden />
          {unread > 0 && (
            <span className="bg-destructive text-destructive-foreground absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t("menu.open")}
            className="bg-primary text-primary-foreground flex size-11 shrink-0 items-center justify-center rounded-full outline-hidden max-sm:size-10 focus-visible:ring-3 focus-visible:ring-ring"
          >
            <User className="size-5" strokeWidth={1.75} aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={8}
            className="shadow-pill w-60 rounded-lg border-0 p-2"
          >
            <DropdownMenuItem
              className={itemClass}
              disabled={refresh.busy}
              onSelect={() => void refresh.run()}
            >
              <RefreshCw
                className={cn("size-5", refresh.busy && "animate-spin")}
                strokeWidth={1.75}
                aria-hidden
              />
              {refresh.busy ? t("refresh.refreshing") : t("refresh.button")}
            </DropdownMenuItem>
            {menu.map((m) => (
              <DropdownMenuItem
                key={m.key}
                className={itemClass}
                onSelect={() => {
                  if (role === "admin" && m.key === "menu.settings")
                    void navigate({ to: "/admin/settings" });
                  else if (role === "admin" && m.key === "menu.analytics")
                    void navigate({ to: "/admin/income" });
                  else if (role === "admin" && m.key === "menu.expenses")
                    void navigate({ to: "/admin/expenses" });
                  else if (role === "owner" && m.key === "menu.settings")
                    void navigate({ to: "/app/settings" });
                  else if (role === "owner" && m.key === "menu.expenses")
                    void navigate({ to: "/app/expenses" });
                  else if (role === "owner" && m.key === "menu.analytics")
                    void navigate({ to: "/app/analytics" });
                  else if (role === "owner" && m.key === "menu.plans")
                    void navigate({ to: "/app/plans" });
                  else if (role === "owner" && m.key === "menu.subscription")
                    void navigate({ to: "/app/subscription" });
                  else if (role === "admin" && m.key === "menu.referrals")
                    void navigate({ to: "/admin/referrals" });
                  else if (role === "owner" && m.key === "menu.referrals")
                    void navigate({ to: "/app/referrals" });
                  else if (role === "owner" && m.key === "menu.staff")
                    void navigate({ to: "/app/staff" });
                  else if (m.key === "menu.backup")
                    void navigate({ to: role === "admin" ? "/admin/backup" : "/app/backup" });
                  else if (m.key === "menu.announcements") openFeed();
                  else soon(t(m.key));
                }}
              >
                <m.icon className="size-5" strokeWidth={1.75} aria-hidden />
                {t(role === "admin" && m.key === "menu.referrals" ? "nav.referrals" : m.key)}
              </DropdownMenuItem>
            ))}
            {role !== "admin" && (
              <DropdownMenuItem className={itemClass} onSelect={() => setHelpOpen(true)}>
                <CircleHelp className="size-5" strokeWidth={1.75} aria-hidden />
                {t("menu.help")}
              </DropdownMenuItem>
            )}
            {install.visible && (
              <DropdownMenuItem className={itemClass} onSelect={() => void install.run()}>
                <Download className="size-5" strokeWidth={1.75} aria-hidden />
                {t("install.button")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className={itemClass}>
                <Languages className="size-5" strokeWidth={1.75} aria-hidden />
                {t("menu.language")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="shadow-pill rounded-lg border-0 p-2">
                <DropdownMenuRadioGroup
                  value={i18n.language}
                  onValueChange={(v) => setLanguage(v as LanguageCode)}
                >
                  {LANGUAGES.map((l) => (
                    <DropdownMenuRadioItem
                      key={l.code}
                      value={l.code}
                      className="min-h-11 rounded-xl text-[15px]"
                    >
                      {l.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem
              className={itemClass}
              onSelect={() => {
                setDark(!dark);
                setDarkState(!dark);
              }}
            >
              {dark ? (
                <Sun className="size-5" strokeWidth={1.75} aria-hidden />
              ) : (
                <Moon className="size-5" strokeWidth={1.75} aria-hidden />
              )}
              {dark ? t("menu.lightMode") : t("menu.darkMode")}
            </DropdownMenuItem>
            <DropdownMenuItem
              className={itemClass}
              onSelect={(e) => {
                e.preventDefault();
                setSoundsOn(!sound);
                setSoundState(!sound);
                if (!sound) playTone("accepted");
              }}
            >
              {sound ? (
                <Volume2 className="size-5" strokeWidth={1.75} aria-hidden />
              ) : (
                <VolumeX className="size-5" strokeWidth={1.75} aria-hidden />
              )}
              {t(sound ? "sa27.sound.on" : "sa27.sound.off")}
            </DropdownMenuItem>
            <div className="px-3 pt-2 pb-1">
              <p className="text-muted-foreground mb-2 text-xs font-semibold">
                {t("menu.colourTheme")}
              </p>
              <ThemePicker compact />
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className={`${itemClass} text-destructive focus:text-destructive`}
              onSelect={() => {
                void signOut().then(() => navigate({ to: "/login", replace: true }));
              }}
            >
              <LogOut className="size-5" strokeWidth={1.75} aria-hidden />
              {t("menu.logout")}
            </DropdownMenuItem>
            <div className="text-muted-foreground px-3 pt-1 pb-1 text-[11px] leading-5">
              <div className="flex items-center gap-2">
                <Link to="/privacy" className="hover:text-foreground hover:underline">
                  {t("footer.privacy")}
                </Link>
                <span aria-hidden>·</span>
                <Link to="/terms" className="hover:text-foreground hover:underline">
                  {t("footer.terms")}
                </Link>
              </div>
              <p>LibraryPro · {t("footer.version", { version: APP_VERSION })}</p>
              <p>
                {t("footer.madeBy")}{" "}
                <a
                  href={MAKER.url}
                  target="_blank"
                  rel="noopener"
                  className="text-foreground font-medium hover:underline"
                >
                  Pixel Domain Lab
                </a>
              </p>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {install.dialog}
      {role !== "admin" && <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />}
      {role === "owner" && (
        <AnnouncementsSheet
          orgId={orgId}
          open={feedOpen}
          onOpenChange={setFeedOpen}
          purgeReminder={purge.reminder}
          onPurgeSeen={purge.dismiss}
        />
      )}
    </header>
  );
}
