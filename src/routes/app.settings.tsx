import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Archive,
  Building2,
  CalendarClock,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Gift,
  LogOut,
  Moon,
  Receipt,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { HelpDialog } from "@/components/owner/HelpDialog";
import { signOut } from "@/lib/auth";
import { useBranch } from "@/lib/branch-context";
import { ACCENTS, getAccent, isDark, setAccent, setDark, type Accent } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/app/settings")({
  head: () => ({
    meta: [
      { title: "Settings | LibraryPro" },
      { name: "description", content: "Library, plans, staff, backup and app settings." },
      { property: "og:title", content: "Settings | LibraryPro" },
      { property: "og:description", content: "Library, plans, staff, backup and app settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type Row = { key: string; icon: LucideIcon; onClick: () => void; show: boolean };

function Section({ title, rows }: { title: string; rows: Row[] }) {
  const { t } = useTranslation();
  const visible = rows.filter((r) => r.show);
  if (visible.length === 0) return null;
  return (
    <section>
      <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
        {title}
      </h2>
      <ul className="bg-card shadow-soft divide-border divide-y overflow-hidden rounded-2xl">
        {visible.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              onClick={r.onClick}
              className="hover:bg-muted/60 flex min-h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-medium"
            >
              <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
                <r.icon className="size-5" strokeWidth={1.9} aria-hidden />
              </span>
              <span className="min-w-0 flex-1 truncate">{t(r.key)}</span>
              <ChevronRight className="text-muted-foreground size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Page() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isOwner, perms, setSettingsOpen, branch } = useBranch();
  const [helpOpen, setHelpOpen] = useState(false);
  const [dark, setDarkState] = useState(false);
  const [accent, setAccentState] = useState<Accent>("teal");
  useEffect(() => {
    setDarkState(isDark());
    setAccentState(getAccent());
  }, []);

  const manage: Row[] = [
    {
      key: "settingsPage.branch",
      icon: Building2,
      onClick: () => setSettingsOpen(true),
      show: isOwner,
    },
    {
      key: "menu.plans",
      icon: CalendarClock,
      onClick: () => void navigate({ to: "/app/plans" }),
      show: isOwner,
    },
    {
      key: "menu.staff",
      icon: UserCog,
      onClick: () => void navigate({ to: "/app/staff" }),
      show: isOwner,
    },
    {
      key: "menu.expenses",
      icon: Receipt,
      onClick: () => void navigate({ to: "/app/expenses" }),
      show: perms.can_view_expenses,
    },
    {
      key: "menu.backup",
      icon: Archive,
      onClick: () => void navigate({ to: "/app/backup" }),
      show: isOwner,
    },
  ];
  const account: Row[] = [
    {
      key: "menu.subscription",
      icon: CreditCard,
      onClick: () => void navigate({ to: "/app/subscription" }),
      show: isOwner,
    },
    {
      key: "menu.referrals",
      icon: Gift,
      onClick: () => void navigate({ to: "/app/referrals" }),
      show: isOwner,
    },
    { key: "menu.help", icon: CircleHelp, onClick: () => setHelpOpen(true), show: true },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.settings")}</h1>
        {branch && <p className="text-muted-foreground mt-1 truncate text-sm">{branch.name}</p>}
      </div>

      <Section title={t("settingsPage.manage")} rows={manage} />
      <Section title={t("settingsPage.account")} rows={account} />

      <section>
        <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
          {t("settingsPage.appearance")}
        </h2>
        <div className="bg-card shadow-soft space-y-4 rounded-2xl p-4">
          <button
            type="button"
            onClick={() => {
              setDark(!dark);
              setDarkState(!dark);
            }}
            className="flex min-h-11 w-full items-center gap-3 text-left text-[15px] font-medium"
            aria-pressed={dark}
          >
            <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-xl">
              <Moon className="size-5" strokeWidth={1.9} aria-hidden />
            </span>
            <span className="flex-1">{t("menu.darkMode")}</span>
            <span
              className={cn(
                "relative h-6 w-11 rounded-full transition-colors",
                dark ? "bg-primary" : "bg-muted-foreground/30",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 size-5 rounded-full bg-white shadow transition-all",
                  dark ? "left-[22px]" : "left-0.5",
                )}
              />
            </span>
          </button>
          <div>
            <p className="mb-2 text-sm font-medium">{t("menu.colourTheme")}</p>
            <div className="flex flex-wrap gap-3">
              {ACCENTS.map((a) => (
                <button
                  key={a}
                  type="button"
                  data-accent={a}
                  aria-label={t(`menu.accent.${a}`)}
                  aria-pressed={accent === a}
                  onClick={() => {
                    setAccent(a);
                    setAccentState(a);
                  }}
                  className={cn(
                    "bg-brand-gradient size-9 rounded-full",
                    accent === a && "ring-foreground ring-offset-background ring-2 ring-offset-2",
                  )}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      <button
        type="button"
        onClick={() => void signOut().then(() => navigate({ to: "/login", replace: true }))}
        className="bg-card shadow-soft text-destructive flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold"
      >
        <LogOut className="size-5" strokeWidth={1.9} aria-hidden />
        {t("menu.logout")}
      </button>

      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
