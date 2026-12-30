import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { Logo } from "@/components/layout/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FullScreenLoader, fetchMyProfile, homeFor, signOut } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";

export const Route = createFileRoute("/change-password")({
  head: () => ({ meta: [{ title: "Set a new password | LibraryPro" }] }),
  component: ChangePasswordPage,
});

const fieldClass =
  "bg-muted h-12 rounded-full border-0 px-5 pr-12 text-base shadow-none focus-visible:ring-3 focus-visible:ring-ring";

function ChangePasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  /** false = first sign-in (must pick a password); true = opened from Settings by choice. */
  const [byChoice, setByChoice] = useState(false);
  const [home, setHome] = useState<"/admin" | "/app">("/app");
  const [orgId, setOrgId] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Any signed-in user: forced after the first sign-in, or by choice from Settings
  // (30 Dec fix: Super Admin's "Change my password" used to bounce straight back).
  useEffect(() => {
    let cancelled = false;
    fetchMyProfile()
      .then((p) => {
        if (cancelled) return;
        if (!p) return void navigate({ to: "/login", replace: true });
        setByChoice(!p.must_change_password);
        setHome(p.role === "super_admin" ? "/admin" : "/app");
        setOrgId(p.org_id ?? null);
        setReady(true);
      })
      .catch(() => !cancelled && void navigate({ to: "/login", replace: true }));
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (byChoice && !current) return setError(t("auth.wrongCurrent"));
    if (password.length < 8) return setError(t("auth.passwordTooShort"));
    if (password !== confirm) return setError(t("auth.passwordMismatch"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setError(null);
    setBusy(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return void navigate({ to: "/login", replace: true });
      if (byChoice) {
        // Check the current password first, so a phone left signed in can't be taken over.
        const { error: curError } = await supabase.auth.signInWithPassword({
          email: auth.user.email ?? "",
          password: current,
        });
        if (curError) {
          return setError(
            curError.status === 400 ? t("auth.wrongCurrent") : t("auth.networkError"),
          );
        }
      }
      const { error: pwError } = await supabase.auth.updateUser({ password });
      if (pwError) {
        return setError(
          pwError.code === "same_password" ? t("auth.samePassword") : t("auth.passwordRejected"),
        );
      }
      if (!byChoice) {
        const { error: flagError } = await supabase
          .from("profiles")
          .update({ must_change_password: false })
          .eq("user_id", auth.user.id);
        if (flagError) return setError(t("auth.networkError"));
      }
      // They picked their own password now: forget the one the admin/owner gave,
      // and note only the time (Super Admin → Logins shows "Changed by them").
      await supabase.from("login_passwords").delete().eq("user_id", auth.user.id);
      if (orgId) {
        await supabase.from("audit_log").insert({
          org_id: orgId,
          user_id: auth.user.id,
          action: "password_self_changed",
          entity: "profiles",
          entity_id: auth.user.id,
        });
      }
      toast(t("auth.passwordChanged"));
      if (byChoice) return void navigate({ to: home, replace: true });
      const p = await fetchMyProfile();
      void navigate({ to: p ? homeFor(p) : "/login", replace: true });
    } catch {
      setError(t("auth.networkError"));
    } finally {
      setBusy(false);
    }
  };

  if (!ready) return <FullScreenLoader />;

  const toggle = (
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
  );

  return (
    <div className="bg-background flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-sm items-center justify-between">
        <Logo />
        <LanguageToggle />
      </div>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
        <div className="bg-card shadow-soft rounded-lg p-6">
          <h1 className="text-2xl font-bold tracking-tight">
            {t(byChoice ? "auth.changeMineTitle" : "auth.changeTitle")}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t(byChoice ? "auth.changeMineSubtitle" : "auth.changeSubtitle")}
          </p>
          <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4">
            {byChoice ? (
              <div className="grid gap-2">
                <Label htmlFor="current-password">{t("auth.currentPassword")}</Label>
                <Input
                  id="current-password"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  className={fieldClass}
                />
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="new-password">{t("auth.newPassword")}</Label>
              <div className="relative">
                <Input
                  id="new-password"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={fieldClass}
                />
                {toggle}
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="confirm-password">{t("auth.confirmPassword")}</Label>
              <Input
                id="confirm-password"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={fieldClass}
              />
            </div>
            {error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={busy}
              className="bg-primary text-primary-foreground mt-1 flex min-h-12 items-center justify-center gap-2 rounded-full text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
              ) : null}
              {t("auth.savePassword")}
            </button>
          </form>
          <button
            type="button"
            onClick={() =>
              byChoice
                ? void navigate({ to: home, replace: true })
                : void signOut().then(() => navigate({ to: "/login", replace: true }))
            }
            className="text-muted-foreground mt-3 flex min-h-11 w-full items-center justify-center rounded-full text-sm font-medium"
          >
            {byChoice ? t("auth.back") : t("menu.logout")}
          </button>
        </div>
      </main>
    </div>
  );
}
