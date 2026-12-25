import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Gift, Loader2, MessageCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { Logo } from "@/components/layout/Logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { whatsappUrl } from "@/lib/booking-helpers";
import { getJoinInfo, type JoinInfo } from "@/lib/join.functions";
import { MOBILE_RE } from "@/lib/owner-credentials";
import { isValidRefCode, joinAdminUrl, normalizeRefCode } from "@/lib/referral-helpers";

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
 * Step 13E-2: public page behind a library's referral link (/join?ref=CODE). A new library
 * fills a short form; it opens WhatsApp to the Super Admin with the details, the code and a
 * link that opens Add library already filled. Nothing is saved until the Super Admin adds it.
 */
function JoinPage() {
  const { t } = useTranslation();
  const loadInfo = useServerFn(getJoinInfo);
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

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (form.libraryName.trim().length < 2) return setError(t("libraries.errName"));
    if (form.ownerName.trim().length < 2) return setError(t("libraries.errOwner"));
    if (!MOBILE_RE.test(form.mobile)) return setError(t("login.invalidMobile"));
    setError(null);
    const code = isValidRefCode(ref) ? normalizeRefCode(ref) : "";
    const link = joinAdminUrl(window.location.origin, { ...form, ref: code });
    const text = t("join.wa", {
      library: form.libraryName.trim(),
      owner: form.ownerName.trim(),
      mobile: form.mobile,
      city: form.city.trim() || "-",
      code: code || "-",
      link,
    });
    window.open(whatsappUrl(info?.contact, text), "_blank", "noopener,noreferrer");
    setSent(true);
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
          {sent ? (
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
            <form onSubmit={onSubmit} noValidate className="mt-6 grid gap-4">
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
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={!info}
                className="bg-primary text-primary-foreground mt-1 flex min-h-12 items-center justify-center gap-2 rounded-full text-base font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {info ? (
                  <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
                ) : (
                  <Loader2 className="size-5 animate-spin" strokeWidth={1.75} aria-hidden />
                )}
                {t("join.send")}
              </button>
              {info && !info.contact && (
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
