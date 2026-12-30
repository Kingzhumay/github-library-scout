import { useServerFn } from "@tanstack/react-start";
import { Copy, KeyRound, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPushPublicKey } from "@/lib/push.functions";
import { generateVapidKeys } from "@/lib/web-push";

/**
 * Step 7.1 — Super Admin: make the VAPID key pair on this phone (never sent anywhere) and
 * copy it into the Cloudflare Worker secrets. "Check" asks the Worker if keys are there.
 */
export function VapidSetupCard() {
  const { t } = useTranslation();
  const getKey = useServerFn(getPushPublicKey);
  const [keys, setKeys] = useState<{ publicKey: string; privateKey: string } | null>(null);
  const [status, setStatus] = useState<"unknown" | "ready" | "missing">("unknown");
  const [busy, setBusy] = useState(false);

  const check = async () => {
    setBusy(true);
    try {
      setStatus((await getKey()).publicKey ? "ready" : "missing");
    } catch {
      toast.error(t("push.err.failed"));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("push.setup.copied"));
    } catch {
      toast.error(t("push.err.failed"));
    }
  };

  const row = (name: string, value: string, secret: boolean) => (
    <div className="space-y-1">
      <p className="text-xs font-semibold">
        {name} · {secret ? t("push.setup.typeSecret") : t("push.setup.typeText")}
      </p>
      <div className="flex items-center gap-2">
        <code className="bg-muted min-w-0 flex-1 truncate rounded-lg px-2 py-2 text-xs">
          {value}
        </code>
        <Button
          size="icon"
          variant="outline"
          className="size-10 shrink-0"
          aria-label={t("push.setup.copy")}
          onClick={() => void copy(value)}
        >
          <Copy className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );

  return (
    <section>
      <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
        {t("push.setup.section")}
      </h2>
      <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
            <KeyRound className="size-5" strokeWidth={1.9} aria-hidden />
          </span>
          <p className="min-w-0 flex-1 text-sm">{t("push.setup.help")}</p>
        </div>
        {status !== "unknown" && (
          <p className="bg-muted/60 rounded-xl p-3 text-sm font-medium">
            {status === "ready" ? t("push.setup.ready") : t("push.setup.missing")}
          </p>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            variant="outline"
            className="min-h-11"
            disabled={busy}
            onClick={() => void check()}
          >
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {t("push.setup.check")}
          </Button>
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => void generateVapidKeys().then(setKeys)}
          >
            {t("push.setup.make")}
          </Button>
        </div>
        {keys && (
          <div className="space-y-3 border-t pt-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm">
              <li>{t("push.setup.step1")}</li>
              <li>{t("push.setup.step2")}</li>
              <li>{t("push.setup.step3")}</li>
            </ol>
            {row("VAPID_PUBLIC_KEY", keys.publicKey, false)}
            {row("VAPID_PRIVATE_KEY", keys.privateKey, true)}
            <p className="text-destructive text-xs font-medium">{t("push.setup.warn")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
