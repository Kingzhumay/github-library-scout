import { InstallAppButton } from "@/components/layout/InstallApp";
import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { Logo } from "@/components/layout/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchMyProfile, homeFor, signOut } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured, mobileToEmail } from "@/lib/supabase";
import { whatsappUrl } from "@/lib/booking-helpers";
import { useSupportContact } from "@/lib/use-support-contact";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Sign in | LibraryPro" },
      {
        name: "description",
        content: "Sign in to LibraryPro with your mobile number and password.",
      },
      { property: "og:title", content: "Sign in | LibraryPro" },
      {
        property: "og:description",
        content: "Sign in to LibraryPro with your mobile number and password.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LoginPage,
});

const fieldClass =
  "bg-muted h-12 rounded-full border-0 px-5 text-base shadow-none focus-visible:ring-3 focus-visible:ring-ring";

function LoginPage() {
  const { t } = useTranslation();
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const supportContact = useSupportContact();

  // Already signed in: go straight to the right panel.
  useEffect(() => {
    let cancelled = false;
    fetchMyProfile()
      .then((p) => {
        if (p && !cancelled) void navigate({ to: homeFor(p), replace: true });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^[6-9]\d{9}$/.test(mobile)) return setError(t("login.invalidMobile"));
    if (password.length === 0) return setError(t("login.invalidPassword"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setError(null);
    setBusy(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: mobileToEmail(mobile),
        password,
      });
      if (signInError) {
        return setError(
          signInError.status === 400 ? t("auth.wrongCredentials") : t("auth.networkError"),
        );
      }
      const profile = await fetchMyProfile();
      if (!profile) {
        await signOut();
        return setError(t("auth.noProfile"));
      }
      void navigate({ to: homeFor(profile), replace: true });
    } catch {
      setError(t("auth.networkError"));
    } finally {
      setBusy(false);
    }
  };

  // Opens the Super Admin's chat when the public number is set; otherwise the contact picker.
  const whatsappHref = whatsappUrl(supportContact, t("login.whatsappText"));

  return (
    <div className="bg-background flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-sm items-center justify-between">
        <Logo />
        <LanguageToggle />
      </div>

      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
        <div className="bg-card shadow-soft rounded-lg p-6">
          <h1 className="text-2xl font-bold tracking-tight">{t("login.title")}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t("login.subtitle")}</p>

          <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="mobile">{t("login.mobile")}</Label>
              <div className="relative">
                <span className="text-muted-foreground pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-base">
                  +91
                </span>
                <Input
                  id="mobile"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  maxLength={10}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))}
                  placeholder={t("login.mobilePlaceholder")}
                  className={`${fieldClass} pl-14`}
                />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="password">{t("login.password")}</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("login.passwordPlaceholder")}
                  className={`${fieldClass} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? t("login.hidePassword") : t("login.showPassword")}
                  className="text-muted-foreground absolute top-1/2 right-0.5 flex size-11 -translate-y-1/2 items-center justify-center rounded-full"
                >
                  {show ? (
                    <EyeOff className="size-5" strokeWidth={1.75} aria-hidden />
                  ) : (
                    <Eye className="size-5" strokeWidth={1.75} aria-hidden />
                  )}
                </button>
              </div>
            </div>

            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={busy || !isSupabaseConfigured}
              className="bg-primary text-primary-foreground mt-1 flex min-h-12 items-center justify-center gap-2 rounded-full text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
              ) : null}
              {busy ? t("auth.signingIn") : t("login.submit")}
            </button>
            {!isSupabaseConfigured ? (
              <p className="text-muted-foreground text-center text-sm">{t("auth.notConfigured")}</p>
            ) : null}
          </form>

          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-muted hover:bg-accent mt-3 flex min-h-12 items-center justify-center gap-2 rounded-full px-4 text-center text-sm font-medium transition-colors"
          >
            <MessageCircle className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
            {t("login.forgot")}
          </a>
          <a
            href="/student-login"
            className="text-primary mt-3 block text-center text-sm font-medium underline-offset-4 hover:underline"
          >
            {t("x82.login.linkFromOwner")}
          </a>
          <InstallAppButton className="mt-3" />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
