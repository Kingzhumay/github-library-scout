import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Eye, EyeOff, Gift, Loader2, MessageCircle, UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { Logo } from "@/components/layout/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { whatsappUrl } from "@/lib/booking-helpers";
import { getJoinInfo, joinSignup, JOIN_ERRORS, type JoinInfo } from "@/lib/join.functions";
import { getSupabase, mobileToEmail } from "@/lib/supabase";
import { MOBILE_RE } from "@/lib/owner-credentials";
import { isValidRefCode, joinAdminUrl, normalizeRefCode } from "@/lib/referral-helpers";
import { showSaveError } from "@/lib/save-guard";

export const Route = createFileRoute("/join")({
  head: () => ({
    meta: [
      { title: "Join LibraryPro" },
      {
        name: "description",
        content: "Run your study library on LibraryPro: seats, students, fees and income.",
      },
      { property: "og:title", content: "Join LibraryPro" },
      {
        property: "og:description",
        content: "Run your study library on LibraryPro: seats, students, fees and income.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: JoinPage,
});

const fieldClass =
  "bg-muted h-12 rounded-full border-0 px-5 text-base shadow-none focus-visible:ring-3 focus-visible:ring-ring";

/**
 * Public page behind a library's referral link (/join?ref=CODE).
 * - With a valid referral code: the library makes its own login right here. It is created
 *   NOT active: the owner can open the app and look around, but adding anything stays
 *   locked until they buy a subscription (Subscription page). The details can then be sent
 *   to the Super Admin on WhatsApp.
 * - Without a code: the old way, the details go to the Super Admin on WhatsApp.
 */
function JoinPage() {
  const { t } = useTranslation();
  const loadInfo = useServerFn(getJoinInfo);
  const signup = useServerFn(joinSignup);
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [website, setWebsite] = useState(""); // hidden; bots fill it
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);
  const [ref, setRef] = useState("");
  const [info, setInfo] = useState<JoinInfo | null>(null);
  const [form, setForm] = useState({ libraryName: "", ownerName: "", mobile: "", city: "" });
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const code = normalizeRefCode(new URLSearchParams(window.location.search).get("ref"));
    setRef(code);
    loadInfo({ data: { ref: code } })
      .then(setInfo)
      .catch(() => setInfo({ contact: null, referrer: null }));
  }, [loadInfo]);

  // Self sign-up works only with a referral code of a library we know.
  const canSignup = !!info?.referrer && isValidRefCode(ref);

  const adminText = (withLink: boolean) => {
    const code = isValidRefCode(ref) ? normalizeRefCode(ref) : "";
    const details = {
      library: form.libraryName.trim(),
      owner: form.ownerName.trim(),
      mobile: form.mobile,
      city: form.city.trim() || "-",
      code: code || "-",
    };
    return withLink
      ? t("join.wa", {
          ...details,
          link: joinAdminUrl(window.location.origin, { ...form, ref: code }),
        })
      : t("join.waCreated", details);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.libraryName.trim().length < 2) return setError(t("libraries.errName"));
    if (form.ownerName.trim().length < 2) return setError(t("libraries.errOwner"));
    if (!MOBILE_RE.test(form.mobile)) return setError(t("login.invalidMobile"));
    if (!canSignup) {
      setError(null);
      window.open(whatsappUrl(info?.contact, adminText(true)), "_blank", "noopener,noreferrer");
      setSent(true);
      return;
    }
    if (password.length < 8) return setError(t("auth.passwordTooShort"));
    if (password !== password2) return setError(t("auth.passwordMismatch"));
    setError(null);
    setBusy(true);
    try {
      try {
        await signup({ data: { ...form, ref, password, website } });
      } catch (err) {
        const code = err instanceof Error ? err.message : "";
        setBusy(false);
        return setError(
          t(`join.err.${(JOIN_ERRORS as readonly string[]).includes(code) ? code : "LP_FAILED"}`),
        );
      }
      // Sign straight in; if that fails they can still log in from the login page.
      await getSupabase()
        ?.auth.signInWithPassword({ email: mobileToEmail(form.mobile), password })
        .catch(() => null);
      setBusy(false);
      setCreated(true);
    } catch (err) {
      showSaveError(err, () => void onSubmit(e));
    } finally {
      setBusy(false);
    }
  };

  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="bg-background flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-sm items-center justify-between">
        <Logo />
        <LanguageToggle />
      </div>
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
        <div className="bg-card shadow-soft rounded-lg p-6">
          <h1 className="text-2xl font-bold tracking-tight">{t("join.title")}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t("join.subtitle")}</p>
          {info?.referrer && (
            <p className="bg-primary/10 text-primary mt-4 flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium">
              <Gift className="size-5 shrink-0" strokeWidth={1.75} aria-hidden />
              {t("join.invitedBy", { library: info.referrer })}
            </p>
          )}
          {created ? (
            <div className="mt-6 space-y-3 text-sm" role="status">
              <p className="text-base font-semibold">{t("join.createdTitle")}</p>
              <p className="text-muted-foreground">
                {t("join.createdHelp", { mobile: form.mobile })}
              </p>
              <button
                type="button"
                onClick={() =>
                  window.open(
                    whatsappUrl(info?.contact, adminText(false)),
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
                className="bg-muted hover:bg-accent flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 font-medium"
              >
                <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                {t("join.sendDetails")}
              </button>
              <button
                type="button"
                onClick={() => void navigate({ to: "/app/subscription" })}
                className="bg-primary text-primary-foreground flex min-h-12 w-full items-center justify-center rounded-full px-4 font-semibold"
              >
                {t("join.activate")}
              </button>
              <button
                type="button"
                onClick={() => void navigate({ to: "/app" })}
                className="text-muted-foreground flex min-h-11 w-full items-center justify-center rounded-full text-sm font-medium"
              >
                {t("join.lookAround")}
              </button>
            </div>
          ) : sent ? (
            <div className="mt-6 space-y-3 text-sm" role="status">
              <p className="font-semibold">{t("join.sentTitle")}</p>
              <p className="text-muted-foreground">{t("join.sentHelp")}</p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="bg-muted hover:bg-accent flex min-h-12 w-full items-center justify-center rounded-full px-4 font-medium"
              >
                {t("join.again")}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void onSubmit(e)} noValidate className="mt-6 grid gap-4">
              {(
                [
                  ["libraryName", "libraries.name", "text"],
                  ["ownerName", "libraries.owner", "text"],
                  ["mobile", "libraries.phone", "tel"],
                  ["city", "libraries.city", "text"],
                ] as const
              ).map(([k, label, type]) => (
                <div key={k} className="grid gap-2">
                  <Label htmlFor={`join-${k}`}>{t(label)}</Label>
                  <Input
                    id={`join-${k}`}
                    type={type}
                    inputMode={type === "tel" ? "numeric" : undefined}
                    maxLength={type === "tel" ? 10 : 120}
                    autoComplete={type === "tel" ? "tel-national" : "off"}
                    value={form[k]}
                    onChange={(e) =>
                      set(k)(type === "tel" ? e.target.value.replace(/\D/g, "") : e.target.value)
                    }
                    className={fieldClass}
                  />
                </div>
              ))}
              <div className="grid gap-2">
                <Label htmlFor="join-ref">{t("join.code")}</Label>
                <Input
                  id="join-ref"
                  value={ref}
                  maxLength={6}
                  autoComplete="off"
                  autoCapitalize="characters"
                  onChange={(e) => setRef(normalizeRefCode(e.target.value))}
                  className={`${fieldClass} font-mono tracking-widest uppercase`}
                />
                {ref && !isValidRefCode(ref) && (
                  <p className="text-muted-foreground text-xs">{t("join.codeInvalid")}</p>
                )}
              </div>
              {canSignup && (
                <>
                  <div className="grid gap-2">
                    <Label htmlFor="join-pw">{t("join.password")}</Label>
                    <div className="relative">
                      <Input
                        id="join-pw"
                        type={showPw ? "text" : "password"}
                        autoComplete="new-password"
                        maxLength={72}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className={`${fieldClass} pr-12`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw((v) => !v)}
                        aria-label={t(showPw ? "join.hidePw" : "join.showPw")}
                        className="text-muted-foreground absolute top-0 right-0 flex size-12 items-center justify-center rounded-full"
                      >
                        {showPw ? (
                          <EyeOff className="size-5" aria-hidden />
                        ) : (
                          <Eye className="size-5" aria-hidden />
                        )}
                      </button>
                    </div>
                    <p className="text-muted-foreground text-xs">{t("join.passwordHelp")}</p>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="join-pw2">{t("join.password2")}</Label>
                    <Input
                      id="join-pw2"
                      type={showPw ? "text" : "password"}
                      autoComplete="new-password"
                      maxLength={72}
                      value={password2}
                      onChange={(e) => setPassword2(e.target.value)}
                      className={fieldClass}
                    />
                  </div>
                  <input
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    className="hidden"
                  />
                  <p className="text-muted-foreground text-xs">{t("join.notActiveNote")}</p>
                </>
              )}
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={!info || busy}
                className="bg-primary text-primary-foreground mt-1 flex min-h-12 items-center justify-center gap-2 rounded-full text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {!info || busy ? (
                  <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
                ) : canSignup ? (
                  <UserPlus className="size-5" strokeWidth={1.75} aria-hidden />
                ) : (
                  <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                )}
                {canSignup ? t("join.create") : t("join.send")}
              </button>
              {info && !info.contact && !canSignup && (
                <p className="text-muted-foreground text-center text-xs">{t("join.noContact")}</p>
              )}
            </form>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
