import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check, Copy, Eye, EyeOff, Loader2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ownerErrorCode, type OwnerCredentials } from "@/lib/owner-credentials";
import { resetOwnerPassword } from "@/lib/reset-owner-password.functions";
import type { LibraryRow } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";

const dialogClass =
  "bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill";

/** Super admin → library card → Reset password. */
export function ResetPasswordDialog({
  library,
  onOpenChange,
}: {
  library: LibraryRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const callReset = useServerFn(resetOwnerPassword);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [mustChange, setMustChange] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creds, setCreds] = useState<(OwnerCredentials & { mustChange: boolean }) | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (library) {
      setPassword("");
      setShow(false);
      setMustChange(true);
      setError(null);
      setCreds(null);
      setCopied(false);
    }
  }, [library]);

  const message = creds
    ? t("resetPw.message", {
        library: creds.libraryName,
        mobile: creds.mobile,
        password: creds.password,
        url: typeof window === "undefined" ? "" : window.location.origin,
      }) + (creds.mustChange ? `\n${t("resetPw.messageChange")}` : "")
    : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!library) return;
    if (password.trim() && password.trim().length < 8)
      return setError(t("libraries.err.LP_WEAK_PASSWORD"));
    const supabase = getSupabase();
    if (!supabase) return setError(t("auth.notConfigured"));
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (!accessToken) return setError(t("libraries.err.LP_UNAUTHORIZED"));
      const result = await callReset({
        data: { accessToken, orgId: library.id, password: password.trim(), mustChange },
      });
      setCreds({ ...result, mustChange });
      toast(t("resetPw.done"));
    } catch (err) {
      setError(t(`libraries.err.${ownerErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      toast(t("libraries.copied"));
    } catch {
      toast.error(t("libraries.copyFailed"));
    }
  };

  return (
    <Dialog open={!!library} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        {creds ? (
          <>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("resetPw.doneTitle")}</DialogTitle>
              <DialogDescription>{t("resetPw.doneHelp")}</DialogDescription>
            </DialogHeader>
            <dl className="bg-muted grid gap-3 rounded-xl p-4">
              {(
                [
                  ["libraries.name", creds.libraryName],
                  ["login.mobile", creds.mobile],
                  ["resetPw.label", creds.password],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-muted-foreground text-xs">{t(label)}</dt>
                  <dd className="font-mono text-lg font-semibold break-all">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-muted-foreground text-sm">{t("libraries.credsOnce")}</p>
            <DialogFooter className="gap-2">
              <Button variant="outline" className="min-h-11 rounded-full" onClick={copy}>
                {copied ? (
                  <Check strokeWidth={1.75} aria-hidden />
                ) : (
                  <Copy strokeWidth={1.75} aria-hidden />
                )}
                {t("libraries.copy")}
              </Button>
              <Button asChild className="min-h-11 rounded-full">
                <a
                  href={`https://wa.me/91${creds.mobile}?text=${encodeURIComponent(message)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MessageCircle strokeWidth={1.75} aria-hidden />
                  {t("libraries.whatsapp")}
                </a>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("resetPw.title")}</DialogTitle>
              <DialogDescription className="leading-relaxed">
                {library?.name} · {library?.owner_name}
                <br />
                {t("resetPw.help")}
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <label htmlFor="reset-pw" className="text-sm font-medium">
                {t("resetPw.label")}
              </label>
              <div className="relative">
                <Input
                  id="reset-pw"
                  type={show ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("resetPw.placeholder")}
                  className="min-h-11 rounded-xl pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? t("resetPw.hide") : t("resetPw.show")}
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
            <label className="flex items-start gap-3 text-sm">
              <Checkbox
                checked={mustChange}
                onCheckedChange={(v) => setMustChange(v === true)}
                className="mt-0.5"
              />
              {t("resetPw.mustChange")}
            </label>
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={() => onOpenChange(false)}
              >
                {t("libraries.cancel")}
              </Button>
              <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
                {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
                {t("resetPw.submit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
