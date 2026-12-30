import { useServerFn } from "@tanstack/react-start";
import { Bell, BellOff, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getPushPublicKey, sendTestPush } from "@/lib/push.functions";
import {
  deviceId,
  pushIsOn,
  pushSupport,
  turnPushOff,
  turnPushOn,
  type PushSupport,
} from "@/lib/push-client";
import { getSupabase } from "@/lib/supabase";

type State = "loading" | PushSupport | "denied" | "off" | "on";

/**
 * Step 7.1 — "Turn on notifications" for this phone + a test push. Opening Settings makes
 * no network call: the state comes from the browser. The Worker is called only on a tap.
 */
export function PushCard() {
  const { t } = useTranslation();
  const getKey = useServerFn(getPushPublicKey);
  const sendTest = useServerFn(sendTestPush);
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState<"on" | "off" | "test" | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const support = await pushSupport();
      let next: State = support;
      if (support === "ok") {
        if (Notification.permission === "denied") next = "denied";
        else next = (await pushIsOn()) ? "on" : "off";
      }
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, []);

  const on = async () => {
    setBusy("on");
    try {
      const r = await turnPushOn(async () => (await getKey()).publicKey);
      if (r === "on") {
        setState("on");
        toast.success(t("push.turnedOn"));
      } else if (r === "denied") {
        setState("denied");
      } else {
        toast.error(
          t(
            `push.err.${r === "not-set-up" ? "notSetUp" : r === "db-missing" ? "dbMissing" : "failed"}`,
          ),
        );
      }
    } catch {
      toast.error(t("push.err.failed"));
    } finally {
      setBusy(null);
    }
  };

  const off = async () => {
    setBusy("off");
    try {
      await turnPushOff();
      setState("off");
      toast.success(t("push.turnedOff"));
    } catch {
      toast.error(t("push.err.failed"));
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const session = (await getSupabase()?.auth.getSession())?.data.session;
      if (!session) throw new Error("LP_UNAUTHORIZED");
      const r = await sendTest({
        data: {
          accessToken: session.access_token,
          deviceId: deviceId(),
          title: t("push.testTitle"),
          body: t("push.testBody"),
        },
      });
      if (r.sent) toast.success(t("push.testSent"));
      else if (r.gone) {
        setState("off");
        toast.error(t("push.err.gone"));
      } else toast.error(t("push.err.failed"));
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      if (m.includes("LP_NO_SUBSCRIPTION")) {
        setState("off");
        toast.error(t("push.err.gone"));
      } else if (m.includes("LP_RATE_LIMITED")) toast.error(t("push.err.tooMany"));
      else if (m.includes("LP_PUSH_NOT_SET_UP")) toast.error(t("push.err.notSetUp"));
      else if (m.includes("LP_PUSH_DB_MISSING")) toast.error(t("push.err.dbMissing"));
      else toast.error(t("push.err.failed"));
    } finally {
      setBusy(null);
    }
  };

  const note: Record<string, string> = {
    unsupported: t("push.unsupported"),
    "ios-install": t("push.iosInstall"),
    "no-worker": t("push.noWorker"),
    denied: t("push.denied"),
  };

  return (
    <section>
      <h2 className="text-muted-foreground mb-2 px-1 text-xs font-semibold tracking-wider uppercase">
        {t("push.section")}
      </h2>
      <div className="bg-card shadow-soft space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-xl">
            {state === "on" ? (
              <Bell className="size-5" strokeWidth={1.9} aria-hidden />
            ) : (
              <BellOff className="size-5" strokeWidth={1.9} aria-hidden />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-medium">{t("push.title")}</p>
            <p className="text-muted-foreground text-sm">
              {state === "loading" ? "…" : state === "on" ? t("push.isOn") : t("push.isOff")}
            </p>
          </div>
        </div>

        {note[state] && <p className="bg-muted/60 rounded-xl p-3 text-sm">{note[state]}</p>}

        {state === "off" && (
          <Button className="min-h-11 w-full" disabled={busy !== null} onClick={() => void on()}>
            {busy === "on" && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {t("push.turnOn")}
          </Button>
        )}
        {state === "on" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button className="min-h-11" disabled={busy !== null} onClick={() => void test()}>
              {busy === "test" && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t("push.sendTest")}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy !== null}
              onClick={() => void off()}
            >
              {busy === "off" && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {t("push.turnOff")}
            </Button>
          </div>
        )}
        <p className="text-muted-foreground text-xs">{t("push.iphoneHelp")}</p>
      </div>
    </section>
  );
}
