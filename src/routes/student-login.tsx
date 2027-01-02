import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { Logo } from "@/components/layout/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchMyProfile, signOut } from "@/lib/auth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  studentLogin,
  studentSession,
  type StudentLoginResult,
} from "@/lib/student-login.functions";
import { clearSessionTag, getSessionTag, saveSessionTag } from "@/lib/student-session";
import { getDeviceKey } from "@/lib/student-device";
import { clearStudentTab } from "@/lib/student-tabs";
import { StudentShell } from "@/components/student/StudentShell";
import type { LibraryState } from "@/lib/student-login-helpers";
import { formatDateTimeIST } from "@/lib/income-helpers";
import { digitsOnly, studentErrorCode, timeLeft } from "@/lib/student-pin-share";

export const Route = createFileRoute("/student-login")({
  head: () => ({
    meta: [
      { title: "Student login | LibraryPro" },
      { name: "description", content: "Students sign in with phone number and 6-digit PIN." },
      { property: "og:title", content: "Student login | LibraryPro" },
      {
        property: "og:description",
        content: "Students sign in with phone number and 6-digit PIN.",
      },
    ],
  }),
  component: StudentLoginPage,
});

const fieldClass =
  "bg-muted h-12 rounded-full border-0 px-5 text-base shadow-none focus-visible:ring-3 focus-visible:ring-ring";
const btnClass =
  "bg-primary text-primary-foreground flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-60";

type Choice = Extract<StudentLoginResult, { kind: "choose" }>["options"];

/**
 * Step 8.2b — phone + PIN → Worker (`studentLogin`) → session saved in this browser.
 * Step 8.7a — once logged in, the student app shell (header + allowed tabs) replaces the form.
 */
function StudentLoginPage() {
  const { t, i18n } = useTranslation();
  const login = useServerFn(studentLogin);
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [choices, setChoices] = useState<Choice | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [moved, setMoved] = useState(false);
  const [, tick] = useState(0);

  const checkSession = useServerFn(studentSession);
  const [who, setWho] = useState<{ name: string; library: string } | null>(null);
  const [libState, setLibState] = useState<LibraryState>("live");
  const [branchId, setBranchId] = useState<string | null>(null);

  // 8.5a: on open and whenever the app comes back, ask the Worker if this login is still
  // valid (PIN reset / Reset phone / moved to another phone → ended → log out at once).
  // No internet = keep the login; the next Worker action checks again anyway.
  useEffect(() => {
    let alive = true;
    const verify = async () => {
      const p = await fetchMyProfile().catch(() => null);
      if (!alive || p?.role !== "student") return;
      setSignedIn(true);
      const sb = getSupabase();
      const token = (await sb?.auth.getSession())?.data.session?.access_token;
      const tag = getSessionTag();
      let ended = !token || !tag;
      if (!ended) {
        try {
          const deviceKey = await getDeviceKey();
          const res = await checkSession({
            data: { accessToken: token!, sessionTag: tag!, deviceKey },
          });
          if (res.kind === "ok") {
            if (alive) {
              setWho({ name: res.name, library: res.library });
              setBranchId(res.branchId || null);
              setLibState(res.libraryState ?? "live");
            }
            return;
          }
          ended = true;
        } catch {
          return;
        }
      }
      if (!ended || !alive) return;
      await signOut();
      clearSessionTag();
      clearStudentTab();
      if (!alive) return;
      setSignedIn(false);
      setWho(null);
      setBranchId(null);
      setError(t("x85.ended"));
    };
    void verify();
    const onVisible = () => document.visibilityState === "visible" && void verify();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [checkSession, t]);

  useEffect(() => {
    if (!lockedUntil) return;
    const id = setInterval(() => {
      if (Date.parse(lockedUntil) <= Date.now()) setLockedUntil(null);
      tick((n) => n + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [lockedUntil]);

  const go = async (studentId?: string) => {
    setError(null);
    if (phone.length !== 10) return setError(t("x82.login.badPhone"));
    if (pin.length !== 6) return setError(t("x82.login.badPin"));
    setBusy(true);
    try {
      const deviceKey = await getDeviceKey();
      const res = await login({ data: { phone, pin, studentId, deviceKey } });
      if (res.kind === "choose") return setChoices(res.options);
      if (res.kind === "locked") return setLockedUntil(res.until);
      if (res.kind === "phoneFull") {
        setChoices(null);
        return setError(t("x84.phoneFull", { count: res.count }));
      }
      if (res.kind === "needOwner") {
        setChoices(null);
        return setError(t("x84.needOwner", { date: formatDateTimeIST(res.nextAt, i18n.language) }));
      }
      const sb = getSupabase();
      if (!sb) throw new Error("LP_NOT_CONFIGURED");
      const { error: sErr } = await sb.auth.setSession({
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
      });
      if (sErr) throw new Error("LP_FAILED");
      saveSessionTag(res.sessionTag);
      // Show name · library right after login too (before, only a reopen showed it).
      setWho(res.name ? { name: res.name, library: res.library } : null);
      setBranchId(res.branchId || null);
      setLibState(res.libraryState ?? "live");
      setChoices(null);
      setPin("");
      setMoved(res.moved);
      setSignedIn(true);
    } catch (err) {
      setError(t(`x82.err.${studentErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void go();
  };

  const logout = async () => {
    await signOut();
    clearSessionTag();
    clearStudentTab();
    setWho(null);
    setBranchId(null);
    setMoved(false);
    setLibState("live");
    setSignedIn(false);
  };

  if (signedIn)
    return (
      <StudentShell
        who={who}
        moved={moved}
        libraryState={libState}
        branchId={branchId}
        onLogout={logout}
      />
    );

  return (
    <div className="bg-background flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-sm items-center justify-between">
        <Logo />
        <LanguageToggle />
      </div>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
        <div className="bg-card shadow-soft rounded-lg p-6">
          {choices ? (
            <div className="grid gap-3">
              <h1 className="text-2xl font-bold tracking-tight">{t("x82.login.whoTitle")}</h1>
              {choices.map((c) => (
                <button
                  key={c.studentId}
                  type="button"
                  disabled={busy}
                  className="bg-muted hover:bg-accent min-h-12 rounded-2xl px-4 py-2 text-left disabled:opacity-60"
                  onClick={() => void go(c.studentId)}
                >
                  <span className="block font-semibold">{c.name}</span>
                  <span className="text-muted-foreground block text-xs">{c.library}</span>
                </button>
              ))}
              <button
                type="button"
                className="text-muted-foreground text-sm"
                onClick={() => setChoices(null)}
              >
                {t("x82.login.back")}
              </button>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-bold tracking-tight">{t("x82.login.title")}</h1>
              <p className="text-muted-foreground mt-1 text-sm">{t("x82.login.subtitle")}</p>
              <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4">
                <div className="grid gap-2">
                  <Label htmlFor="st-phone">{t("x82.login.phone")}</Label>
                  <Input
                    id="st-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={phone}
                    onChange={(e) => setPhone(digitsOnly(e.target.value, 10))}
                    placeholder="9876543210"
                    className={fieldClass}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="st-pin">{t("x82.login.pin")}</Label>
                  <Input
                    id="st-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={pin}
                    onChange={(e) => setPin(digitsOnly(e.target.value, 6))}
                    placeholder="••••••"
                    className={`${fieldClass} tracking-[0.4em]`}
                  />
                </div>
                {lockedUntil ? (
                  <p role="alert" className="text-destructive text-sm">
                    {t("x82.login.locked", { time: timeLeft(lockedUntil) })}
                  </p>
                ) : error ? (
                  <p role="alert" className="text-destructive text-sm">
                    {error}
                  </p>
                ) : null}
                <button
                  type="submit"
                  disabled={busy || !!lockedUntil || !isSupabaseConfigured}
                  className={btnClass}
                >
                  {busy ? (
                    <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
                  ) : null}
                  {t("x82.login.submit")}
                </button>
                <p className="text-muted-foreground text-center text-xs">{t("x82.login.help")}</p>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
