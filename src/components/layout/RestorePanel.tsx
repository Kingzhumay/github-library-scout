import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, FileUp, Info, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { totalRows, type BackupFile } from "@/lib/backup";
import {
  availableGroups,
  fileProblem,
  groupTotals,
  neededBy,
  runRestore,
  withNeeds,
  type FailKind,
  type FileProblem,
  type RestoreGroupKey,
  type RestoreResult,
} from "@/lib/restore";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";

const card = "bg-card shadow-soft rounded-[20px] p-5";
const MAX_BYTES = 50 * 1024 * 1024;

function istDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** File text; FileReader for older phone browsers without Blob.text(). */
function readText(f: File): Promise<string> {
  if (typeof f.text === "function") return f.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ""));
    r.onerror = () => reject(r.error);
    r.readAsText(f);
  });
}

export function RestorePanel({
  isAdmin,
  orgId,
  writable = true,
  audit = false,
}: {
  isAdmin: boolean;
  /** Owner: their library. Restore accepts only a backup of this library. */
  orgId?: string | null;
  /** Owner's plan is running (RLS blocks writes otherwise). */
  writable?: boolean;
  audit?: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ data: BackupFile; name: string } | null>(null);
  const [problem, setProblem] = useState<FileProblem | null>(null);
  const [picked, setPicked] = useState<Set<RestoreGroupKey>>(new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<RestoreResult | null>(null);

  const groups = useMemo(() => (file ? availableGroups(file.data, isAdmin) : []), [file, isAdmin]);
  const availKeys = useMemo(() => groups.map((g) => g.key), [groups]);
  const selected = useMemo(() => withNeeds(picked, availKeys), [picked, availKeys]);
  const allOn = groups.length > 0 && groups.every((g) => selected.has(g.key));
  const selectedRows = groups.filter((g) => selected.has(g.key)).reduce((n, g) => n + g.count, 0);

  const onFile = async (f: File | undefined) => {
    setResult(null);
    setFile(null);
    setPicked(new Set());
    setProblem(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setProblem("invalid");
    try {
      const data = JSON.parse(await readText(f)) as unknown;
      const p = fileProblem(data, { isAdmin, orgId });
      if (p) return setProblem(p);
      setFile({ data: data as BackupFile, name: f.name });
    } catch {
      setProblem("invalid");
    }
  };

  const toggle = (k: RestoreGroupKey, on: boolean) => {
    setPicked(() => {
      const next = new Set(selected);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });
  };

  const run = async () => {
    const supabase = getSupabase();
    if (!supabase || !file) return;
    setConfirm(false);
    setBusy(true);
    setProgress(0);
    setResult(null);
    try {
      const res = await runRestore(supabase, file.data, selected, {
        onProgress: (d, total) => setProgress(Math.round((d / Math.max(total, 1)) * 100)),
      });
      setResult(res);
      const added = res.tables.reduce((n, r) => n + r.added, 0);
      toast.success(t("restore.done", { count: added }));
      await qc.invalidateQueries();
      if (audit && orgId) {
        const uid = (await supabase.auth.getUser()).data.user?.id;
        if (uid)
          await supabase
            .from("audit_log")
            .insert({ org_id: orgId, user_id: uid, action: "backup.restore", entity: "backup" })
            .then(
              () => undefined,
              () => undefined,
            );
      }
    } catch (e) {
      const msg = (e as { message?: string })?.message ?? "";
      toast.error(t("restore.failed"), { description: msg || undefined });
    } finally {
      setBusy(false);
    }
  };

  const reasonText = (r: Partial<Record<FailKind, number>>) =>
    (Object.entries(r) as [FailKind, number][])
      .filter(([, n]) => n > 0)
      .map(([k, n]) => t(`restore.reason.${k}`, { count: n }))
      .join(" · ");

  return (
    <section className={card}>
      <div className="flex items-start gap-3">
        <span className="bg-primary/10 text-primary grid size-11 shrink-0 place-items-center rounded-full">
          <RotateCcw className="size-5" strokeWidth={1.75} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{t("restore.title")}</h2>
          <p className="text-muted-foreground mt-1 text-sm">{t("restore.intro")}</p>
        </div>
      </div>

      {!writable && (
        <p className="mt-4 rounded-xl bg-amber-500/15 px-4 py-3 text-sm font-medium text-amber-800 dark:text-amber-300">
          {t("restore.locked")}
        </p>
      )}

      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <Button
        variant="outline"
        className="mt-4 h-12 w-full rounded-full text-base"
        disabled={busy || !writable}
        onClick={() => input.current?.click()}
      >
        <FileUp className="size-5" aria-hidden />
        {file ? t("restore.chooseOther") : t("restore.choose")}
      </Button>

      {problem && (
        <p className="text-destructive mt-3 flex gap-2 text-sm" role="alert">
          <AlertTriangle className="size-4 shrink-0 translate-y-0.5" aria-hidden />
          {t(`restore.problem.${problem}`)}
        </p>
      )}

      {file && (
        <div className="mt-4 space-y-4">
          <div className="bg-muted rounded-xl px-4 py-3 text-sm">
            <p className="font-medium break-all">{file.name}</p>
            <p className="text-muted-foreground mt-0.5 text-xs">
              {file.data.scope?.kind === "platform"
                ? t("restore.fileAll")
                : (file.data.scope?.org_name ?? t("restore.fileLibrary"))}
              {" · "}
              {istDateTime(file.data.created_at)}
              {" · "}
              {t("backup.totalRows", { count: totalRows(file.data) })}
            </p>
          </div>

          <div>
            <label className="flex cursor-pointer items-center gap-3 border-b pb-3 font-medium">
              <Checkbox
                checked={allOn}
                disabled={busy}
                onCheckedChange={(v) => setPicked(v === true ? new Set(availKeys) : new Set())}
              />
              {t("restore.selectAll")}
            </label>
            <ul className="mt-2 space-y-1">
              {groups.map((g) => {
                const on = selected.has(g.key);
                const by = on ? neededBy(g.key, selected) : [];
                return (
                  <li key={g.key}>
                    <label
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-xl px-1 py-2",
                        by.length > 0 && "cursor-default",
                      )}
                    >
                      <Checkbox
                        className="mt-0.5"
                        checked={on}
                        disabled={busy || by.length > 0}
                        onCheckedChange={(v) => toggle(g.key, v === true)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-medium">
                            {t(`restore.groups.${g.key}`)}
                          </span>
                          <span className="text-muted-foreground text-xs tabular-nums">
                            {g.count}
                          </span>
                        </span>
                        {by.length > 0 && (
                          <span className="text-muted-foreground block text-xs">
                            {t("restore.neededFor", {
                              list: by.map((k) => t(`restore.groups.${k}`)).join(", "),
                            })}
                          </span>
                        )}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>

          <ul className="text-muted-foreground space-y-1.5 text-xs">
            {["onlyMissing", "photos", "bin", "receipts", ...(isAdmin ? ["logins"] : [])].map(
              (k) => (
                <li key={k} className="flex gap-2">
                  <Info className="size-3.5 shrink-0 translate-y-0.5" aria-hidden />
                  {t(`restore.note.${k}`)}
                </li>
              ),
            )}
          </ul>

          {busy && (
            <div className="space-y-2" aria-live="polite">
              <Progress value={progress} />
              <p className="text-muted-foreground text-xs">
                {t("restore.working", { pct: progress })}
              </p>
            </div>
          )}

          <Button
            className="h-12 w-full rounded-full text-base"
            disabled={busy || selected.size === 0 || !writable}
            onClick={() => setConfirm(true)}
          >
            {busy ? (
              <Loader2 className="size-5 animate-spin" aria-hidden />
            ) : (
              <RotateCcw className="size-5" aria-hidden />
            )}
            {busy ? t("restore.restoring") : t("restore.button", { count: selected.size })}
          </Button>
        </div>
      )}

      {result && (
        <div className="mt-5 space-y-3" aria-live="polite">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />
            {t("restore.resultTitle")}
          </div>
          <ul className="space-y-2 text-sm">
            {groups
              .filter((g) => selected.has(g.key))
              .map((g) => {
                const s = groupTotals(result, g.key);
                return (
                  <li key={g.key} className="bg-muted rounded-xl px-3 py-2">
                    <span className="font-medium">{t(`restore.groups.${g.key}`)}</span>
                    <span className="text-muted-foreground block text-xs">
                      {s.missingInDb
                        ? t("restore.missingInDb")
                        : t("restore.line", { added: s.added, existing: s.existing })}
                    </span>
                    {s.failed > 0 && (
                      <span className="block text-xs text-amber-700 dark:text-amber-400">
                        {t("restore.notAdded", { count: s.failed })}: {reasonText(s.reasons)}
                      </span>
                    )}
                  </li>
                );
              })}
          </ul>
          {result.studentsToBin > 0 && (
            <p className="text-muted-foreground text-xs">
              {t("restore.studentsToBin", { count: result.studentsToBin })}
            </p>
          )}
          {result.paymentsRenumbered > 0 && (
            <p className="text-muted-foreground text-xs">
              {t("restore.renumbered", { count: result.paymentsRenumbered })}
            </p>
          )}
          {result.librariesAdded > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              {t("restore.librariesAdded", { count: result.librariesAdded })}
            </p>
          )}
        </div>
      )}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("restore.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("restore.confirmText", { count: selectedRows })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("restore.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void run()}>{t("restore.confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
