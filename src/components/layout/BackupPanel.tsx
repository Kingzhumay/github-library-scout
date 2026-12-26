import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import {
  Archive,
  CheckCircle2,
  Download,
  ImageOff,
  Loader2,
  Share2,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { APP_VERSION } from "@/lib/app-info";
import {
  backupFileName,
  collectBackup,
  daysBetweenIST,
  downloadJson,
  getLastBackup,
  makeBackupFile,
  setLastBackup,
  totalRows,
  type BackupFile,
  type BackupScope,
} from "@/lib/backup";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { BackupScopeInfo } from "@/components/layout/BackupScopeInfo";

const card = "bg-card shadow-soft rounded-[20px] p-5";

/** Rows shown in the summary after a backup (others are still in the file). */
const SUMMARY = ["students", "bookings", "payments", "expenses", "branches"] as const;

export function BackupPanel({
  scope,
  /** Write an audit_log row (only the library's own owner can). */
  audit = false,
}: {
  scope: BackupScope | null;
  audit?: boolean;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [last, setLast] = useState<Date | null>(null);
  const [done, setDone] = useState<{ file: BackupFile; name: string } | null>(null);
  const scopeKey = scope ? (scope.kind === "platform" ? "platform" : scope.orgId) : "";

  useEffect(() => {
    setLast(scope ? getLastBackup(scope) : null);
    setDone(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);

  const run = async () => {
    const supabase = getSupabase();
    if (!supabase || !scope) return;
    setBusy(true);
    setProgress(0);
    setDone(null);
    try {
      const { tables, skipped } = await collectBackup(supabase, scope, (d, total) =>
        setProgress(Math.round((d / total) * 100)),
      );
      const at = new Date();
      const file = makeBackupFile(scope, tables, skipped, at, APP_VERSION);
      const name = backupFileName(scope, at);
      downloadJson(file, name);
      setLastBackup(scope, at);
      setLast(at);
      setDone({ file, name });
      toast.success(t("backup.saved"));
      const uid = audit ? (await supabase.auth.getUser()).data.user?.id : undefined;
      if (uid && scope.kind === "org") {
        await supabase
          .from("audit_log")
          .insert({
            org_id: scope.orgId,
            user_id: uid,
            action: "backup.download",
            entity: "backup",
          })
          .then(
            () => undefined,
            () => undefined,
          );
      }
    } catch (e) {
      const msg = (e as { message?: string })?.message ?? "";
      toast.error(t("backup.failed"), { description: msg || undefined });
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!done) return;
    const f = new File([JSON.stringify(done.file)], done.name, { type: "application/json" });
    try {
      await navigator.share({ files: [f], title: done.name });
    } catch {
      /* user closed the share sheet */
    }
  };
  const canShare =
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function" &&
    !!done &&
    navigator.canShare({
      files: [new File(["{}"], done.name, { type: "application/json" })],
    });

  const ago = last ? daysBetweenIST(last, new Date()) : null;
  const stale = ago === null || ago >= 7;

  return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex items-start gap-3">
          <span className="bg-primary/10 text-primary grid size-11 shrink-0 place-items-center rounded-full">
            <Archive className="size-5" strokeWidth={1.75} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold">
              {scope?.kind === "platform" ? t("backup.platformTitle") : t("backup.title")}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {scope?.kind === "platform" ? t("backup.platformIntro") : t("backup.intro")}
            </p>
          </div>
        </div>

        <div
          className={cn(
            "mt-4 rounded-xl px-4 py-3 text-sm font-medium",
            stale
              ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
          )}
        >
          {ago === null
            ? t("backup.never")
            : ago === 0
              ? t("backup.lastToday")
              : t("backup.lastDays", { count: ago })}
        </div>

        {busy && (
          <div className="mt-4 space-y-2" aria-live="polite">
            <Progress value={progress} />
            <p className="text-muted-foreground text-xs">
              {t("backup.working", { pct: progress })}
            </p>
          </div>
        )}

        <Button
          className="mt-4 h-12 w-full rounded-full text-base"
          onClick={() => void run()}
          disabled={busy || !scope}
        >
          {busy ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <Download className="size-5" aria-hidden />
          )}
          {busy ? t("backup.creating") : t("backup.button")}
        </Button>
      </section>

      {done && (
        <section className={card}>
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />
            {t("backup.doneTitle")}
          </div>
          <p className="text-muted-foreground mt-1 text-sm break-all">{done.name}</p>
          <ul className="mt-3 grid grid-cols-2 gap-2 text-sm">
            {SUMMARY.filter((k) => k in done.file.counts).map((k) => (
              <li key={k} className="bg-muted rounded-xl px-3 py-2">
                <span className="text-muted-foreground block text-xs">
                  {t(`backup.tables.${k}`)}
                </span>
                <span className="font-semibold">{done.file.counts[k]}</span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-3 text-xs">
            {t("backup.totalRows", { count: totalRows(done.file) })}
          </p>
          {done.file.skipped.length > 0 && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
              {t("backup.skipped", { list: done.file.skipped.join(", ") })}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="rounded-full"
              onClick={() => downloadJson(done.file, done.name)}
            >
              <Download className="size-4" aria-hidden />
              {t("backup.downloadAgain")}
            </Button>
            {canShare && (
              <Button variant="outline" className="rounded-full" onClick={() => void share()}>
                <Share2 className="size-4" aria-hidden />
                {t("backup.share")}
              </Button>
            )}
          </div>
        </section>
      )}

      <BackupScopeInfo platform={scope?.kind === "platform"} />

      <section className={cn(card, "space-y-3 text-sm")}>
        <p className="flex gap-3">
          <ShieldCheck className="text-primary size-5 shrink-0" aria-hidden />
          <span>{t("backup.keepSafe")}</span>
        </p>
        <p className="flex gap-3">
          <ImageOff className="text-muted-foreground size-5 shrink-0" aria-hidden />
          <span className="text-muted-foreground">{t("backup.noPhotos")}</span>
        </p>
      </section>
    </div>
  );
}
