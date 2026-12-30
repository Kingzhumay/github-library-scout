import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  BadgePercent,
  BarChart3,
  ChevronRight,
  DatabaseBackup,
  Gift,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Megaphone,
  Moon,
  Receipt,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemePicker } from "@/components/settings/ThemePicker";
import { UsageCard } from "@/components/admin/UsageCard";
import { PushCard } from "@/components/push/PushCard";
import { VapidSetupCard } from "@/components/push/VapidSetupCard";
import { signOut } from "@/lib/auth";
import {
  PLATFORM_KEYS,
  useExpiringDays,
  usePlatformSetting,
  useSavePlatformSetting,
} from "@/lib/platform-settings";
import { EXPIRING_DAY_PRESETS, MAX_EXPIRING_DAYS, MIN_EXPIRING_DAYS } from "@/lib/library-insights";
import {
  ACCENTS,
  BUILTIN_ACCENT,
  applyPlatformDefault,
  applyPlatformTheme,
  isThemeMode,
  THEME_MODES,
  type ThemeMode,
  isAccent,
  isDark,
  setDark,
  type Accent,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/settings")({
  head: () => ({
    meta: [
      { title: "Settings | LibraryPro" },
      { name: "description", content: "Super Admin platform settings." },
      { property: "og:title", content: "Settings | LibraryPro" },
      { property: "og:description", content: "Super Admin platform settings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type Row = {
  key: string;
  icon: LucideIcon;
  to:
    | "/admin/logins"
    | "/admin/income"
    | "/admin/expenses"
    | "/admin/plans"
    | "/admin/offers"
    | "/admin/referrals"
    | "/admin/announce"
    | "/admin/backup";
};
const POWERS: Row[] = [
  { key: "nav.logins", icon: KeyRound, to: "/admin/logins" },
  { key: "aIncome.title", icon: BarChart3, to: "/admin/income" },
  { key: "menu.expenses", icon: Receipt, to: "/admin/expenses" },
  { key: "nav.plans", icon: Layers, to: "/admin/plans" },
  { key: "nav.offers", icon: BadgePercent, to: "/admin/offers" },
  { key: "nav.referrals", icon: Gift, to: "/admin/referrals" },
  { key: "nav.announce", icon: Megaphone, to: "/admin/announce" },
  { key: "menu.backup", icon: DatabaseBackup, to: "/admin/backup" },
];

function Page() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const save = useSavePlatformSetting();
  const accentQ = usePlatformSetting(PLATFORM_KEYS.defaultAccent.key);
  const contactQ = usePlatformSetting(PLATFORM_KEYS.contact.key);
  const modeQ = usePlatformSetting(PLATFORM_KEYS.defaultMode.key);
  const mode: ThemeMode = isThemeMode(modeQ.data) ? modeQ.data : "system";
  const [def, setDef] = useState<Accent>(BUILTIN_ACCENT);
  const [contact, setContact] = useState("");
  const [dark, setDarkState] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const expiring = useExpiringDays();
  const [daysText, setDaysText] = useState("");

  useEffect(() => setDarkState(isDark()), []);
  useEffect(() => {
    if (isAccent(accentQ.data)) setDef(accentQ.data);
  }, [accentQ.data]);
  useEffect(() => setContact(contactQ.data ?? ""), [contactQ.data]);
  useEffect(() => setDaysText(String(expiring.days)), [expiring.days]);

  const saveDefault = async (a: Accent) => {
    setBusy("accent");
    const ok = await save(PLATFORM_KEYS.defaultAccent.key, a, true);
    setBusy(null);
    if (!ok) {
      toast.error(t("fees.err.FAILED"));
      return;
    }
    setDef(a);
    applyPlatformDefault(a);
    toast.success(t("aSettings.defaultSaved", { name: t(`menu.accent.${a}`) }));
  };

  const saveMode = async (m: ThemeMode) => {
    setBusy("mode");
    const ok = await save(PLATFORM_KEYS.defaultMode.key, m, true);
    setBusy(null);
    if (!ok) return void toast.error(t("fees.err.FAILED"));
    applyPlatformTheme({ accent: def, mode: m, resetAt: null });
    setDarkState(isDark());
    toast.success(t("aSettings.modeSaved"));
  };

  // Everyone's own colour / light-dark pick is forgotten the next time their app opens.
  const applyToAll = async () => {
    if (!window.confirm(t("aSettings.applyAllConfirm"))) return;
    setBusy("all");
    const at = new Date().toISOString();
    const ok = await save(PLATFORM_KEYS.themeResetAt.key, at, true);
    setBusy(null);
    if (!ok) return void toast.error(t("fees.err.FAILED"));
    applyPlatformTheme({ accent: def, mode, resetAt: at });
    setDarkState(isDark());
    toast.success(t("aSettings.applyAllDone"));
  };

  const saveContact = async () => {
    const digits = contact.replace(/\D/g, "");
    if (digits && digits.length < 10) {
      toast.error(t("aSettings.contactInvalid"));
      return;
    }
    setBusy("contact");
    const ok = await save(PLATFORM_KEYS.contact.key, digits || null, true);
    setBusy(null);
    if (ok) toast.success(t("expenses.saved"));
    else toast.error(t("fees.err.FAILED"));
  };

  // Step 4.1: renewal reminder window (Super Admin only row, default 7).
  const saveDays = async (raw: string) => {
    const n = Number(raw.trim());
    if (!Number.isInteger(n) || n < MIN_EXPIRING_DAYS || n > MAX_EXPIRING_DAYS) {
      toast.error(
        t("aSettings.renewDaysInvalid", { min: MIN_EXPIRING_DAYS, max: MAX_EXPIRING_DAYS }),
      );
      return;
    }
    setBusy("days");
    const ok = await save(PLATFORM_KEYS.expiringDays.key, String(n), false);
    setBusy(null);
    if (!ok) return void toast.error(t("fees.err.FAILED"));
    setDaysText(String(n));
    toast.success(t("aSettings.renewDaysSaved", { days: n }));
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("nav.settings")}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t("aSettings.subtitle")}</p>
      </div>

      <UsageCard />

      <PushCard />
      <VapidSetupCard />

      <section>
        <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
          {t("aSettings.platformTheme")}
        </h2>
        <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
          <p className="text-muted-foreground text-sm">{t("aSettings.platformThemeHelp")}</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" role="radiogroup">
            {ACCENTS.map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={def === a}
                disabled={busy === "accent"}
                data-accent={a}
                onClick={() => void saveDefault(a)}
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border-2 text-xs font-semibold",
                  def === a ? "border-primary" : "border-transparent bg-muted/50",
                )}
              >
                <span className="bg-primary size-6 rounded-full" aria-hidden />
                {t(`menu.accent.${a}`)}
                {a === BUILTIN_ACCENT && (
                  <span className="text-muted-foreground text-[10px] font-normal">
                    {t("aSettings.builtIn")}
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="grid gap-1.5 border-t pt-3">
            <span id="def-mode" className="text-sm font-semibold">
              {t("aSettings.defaultMode")}
            </span>
            <div role="radiogroup" aria-labelledby="def-mode" className="grid grid-cols-3 gap-2">
              {THEME_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  disabled={busy === "mode"}
                  onClick={() => void saveMode(m)}
                  className={cn(
                    "min-h-11 rounded-xl border px-2 text-sm font-medium",
                    mode === m ? "border-primary bg-primary/10" : "border-border hover:bg-muted",
                  )}
                >
                  {t(`aSettings.mode.${m}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2 border-t pt-3">
            <p className="text-muted-foreground text-xs break-words">
              {t("aSettings.applyAllHelp")}
            </p>
            <Button
              type="button"
              variant="outline"
              disabled={busy === "all"}
              onClick={() => void applyToAll()}
              className="min-h-11 rounded-full"
            >
              {t("aSettings.applyAll")}
            </Button>
          </div>
        </div>
      </section>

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
            <p className="mb-2 text-sm font-medium">{t("aSettings.myTheme")}</p>
            <ThemePicker />
          </div>
        </div>
      </section>

      <section>
        <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
          {t("aSettings.renewReminder")}
        </h2>
        <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
          <p className="text-muted-foreground text-sm">
            {t("aSettings.renewReminderHelp", { days: expiring.days })}
          </p>
          <div
            role="radiogroup"
            aria-label={t("aSettings.renewReminder")}
            className="grid grid-cols-3 gap-2"
          >
            {EXPIRING_DAY_PRESETS.map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={expiring.days === d}
                disabled={busy === "days" || !expiring.ready}
                onClick={() => void saveDays(String(d))}
                className={cn(
                  "min-h-11 rounded-xl border px-2 text-sm font-medium",
                  expiring.days === d
                    ? "border-primary bg-primary/10"
                    : "border-border hover:bg-muted",
                )}
              >
                {t("aSettings.renewDaysOption", { days: d })}
              </button>
            ))}
          </div>
          <label htmlFor="as-renew-days" className="text-sm font-medium">
            {t("aSettings.renewDaysCustom")}
          </label>
          <div className="flex gap-2">
            <Input
              id="as-renew-days"
              type="number"
              inputMode="numeric"
              min={MIN_EXPIRING_DAYS}
              max={MAX_EXPIRING_DAYS}
              value={daysText}
              onChange={(e) => setDaysText(e.target.value)}
              className="min-h-11"
            />
            <Button
              className="min-h-11 rounded-full"
              disabled={busy === "days" || !expiring.ready}
              onClick={() => void saveDays(daysText)}
            >
              {t("expenses.save")}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">{t("aSettings.renewDaysDefault")}</p>
        </div>
      </section>

      <section>
        <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
          {t("aSettings.support")}
        </h2>
        <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
          <label htmlFor="as-contact" className="text-sm font-medium">
            {t("aSettings.contact")}
          </label>
          <div className="flex gap-2">
            <Input
              id="as-contact"
              inputMode="tel"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="9876543210"
              className="min-h-11"
            />
            <Button
              className="min-h-11 rounded-full"
              disabled={busy === "contact"}
              onClick={() => void saveContact()}
            >
              {t("expenses.save")}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">{t("aSettings.contactHelp")}</p>
        </div>
      </section>

      <section>
        <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
          {t("aSettings.powers")}
        </h2>
        <div className="bg-card shadow-soft divide-border divide-y rounded-2xl">
          {POWERS.map((r) => (
            <button
              key={r.to}
              type="button"
              onClick={() => void navigate({ to: r.to })}
              className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-medium"
            >
              <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-xl">
                <r.icon className="size-5" strokeWidth={1.9} aria-hidden />
              </span>
              <span className="flex-1">{t(r.key)}</span>
              <ChevronRight className="text-muted-foreground size-4" aria-hidden />
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
          {t("settingsPage.account")}
        </h2>
        <div className="bg-card shadow-soft divide-border divide-y rounded-2xl">
          <button
            type="button"
            onClick={() => void navigate({ to: "/change-password" })}
            className="flex min-h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-medium"
          >
            <span className="bg-primary/10 text-primary flex size-9 items-center justify-center rounded-xl">
              <Lock className="size-5" strokeWidth={1.9} aria-hidden />
            </span>
            <span className="flex-1">{t("aSettings.changeMine")}</span>
            <ChevronRight className="text-muted-foreground size-4" aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => void signOut().then(() => navigate({ to: "/login", replace: true }))}
            className="text-destructive flex min-h-14 w-full items-center gap-3 px-4 text-left text-[15px] font-medium"
          >
            <span className="bg-destructive/10 flex size-9 items-center justify-center rounded-xl">
              <LogOut className="size-5" strokeWidth={1.9} aria-hidden />
            </span>
            <span className="flex-1">{t("menu.logout")}</span>
          </button>
        </div>
      </section>
    </div>
  );
}
