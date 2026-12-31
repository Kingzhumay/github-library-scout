import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { KeyRound, Loader2, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase";
import { whatsappUrl } from "@/lib/booking-helpers";
import { setStudentPin } from "@/lib/student-login.functions";
import { pinShareText, studentErrorCode } from "@/lib/student-pin-share";

/**
 * Step 8.2b — owner / staff (add students): Set / Reset the student's 6-digit PIN.
 * The PIN comes back once, is shown here only until the dialog closes, and is shared on WhatsApp.
 */
export function StudentPinButton({
  studentId,
  name,
  phone,
  library,
}: {
  studentId: string;
  name: string;
  phone: string;
  library: string;
}) {
  const { t } = useTranslation();
  const call = useServerFn(setStudentPin);
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (pin && !window.confirm(t("x82.pin.confirmAgain"))) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = (await getSupabase()?.auth.getSession()) ?? { data: { session: null } };
      const token = data.session?.access_token;
      if (!token) throw new Error("LP_UNAUTHORIZED");
      const res = await call({ data: { accessToken: token, studentId } });
      setPin(res.pin);
    } catch (err) {
      setError(t(`x82.err.${studentErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/student-login` : "/student-login";

  return (
    <div className="w-full space-y-2 rounded-2xl border p-3">
      <Button variant="outline" className="min-h-11 w-full rounded-full" disabled={busy} onClick={run}>
        {busy ? (
          <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
        ) : (
          <KeyRound strokeWidth={1.75} aria-hidden />
        )}
        {t("x82.pin.button")}
      </Button>
      {pin && (
        <div className="space-y-2 text-center">
          <p className="text-muted-foreground text-xs">{t("x82.pin.once")}</p>
          <p className="font-mono text-3xl font-bold tracking-[0.3em]">{pin}</p>
          <a
            href={whatsappUrl(phone, pinShareText({ name, library, phone, pin, loginUrl }))}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-[#25D366] px-3 text-sm font-semibold text-white"
          >
            <MessageCircle className="size-4" strokeWidth={1.75} aria-hidden />
            {t("x82.pin.share")}
          </a>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
