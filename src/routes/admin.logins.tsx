import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Eye, EyeOff, KeyRound, Loader2, MessageCircle, Pencil, Search } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { NeedsDbUpdate } from "@/components/settings/MonthStepper";
import { listLogins, setLoginPassword, type LoginRow } from "@/lib/admin-logins.functions";
import { formatChangeTime } from "@/lib/login-history";
import { whatsappUrl } from "@/lib/booking-helpers";
import { ownerErrorCode } from "@/lib/owner-credentials";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { STALE_MS } from "@/lib/refresh";

export const Route = createFileRoute("/admin/logins")({
  head: () => ({
    meta: [
      { title: "Logins & passwords | LibraryPro" },
      { name: "description", content: "All owner and staff logins." },
      { property: "og:title", content: "Logins & passwords | LibraryPro" },
      { property: "og:description", content: "All owner and staff logins." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

async function token(): Promise<string> {
  const supabase = getSupabase();
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const tk = data.session?.access_token;
  if (!tk) throw new Error("LP_UNAUTHORIZED");
  return tk;
}

type Who = "all" | "owner" | "staff";

function Page() {
  const { t, i18n } = useTranslation();
  const callList = useServerFn(listLogins);
  const [search, setSearch] = useState("");
  const [who, setWho] = useState<Who>("all");
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<LoginRow | null>(null);
  const q = useQuery({
    queryKey: ["admin-logins"],
    staleTime: STALE_MS,
    queryFn: async () => callList({ data: { accessToken: await token() } }),
  });

  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data?.rows ?? []).filter(
      (r) =>
        (who === "all" || r.role === who) &&
        (!s ||
          r.mobile.includes(s) ||
          (r.name ?? "").toLowerCase().includes(s) ||
          (r.library ?? "").toLowerCase().includes(s)),
    );
  }, [q.data, search, who]);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(t("libraries.copied"));
    } catch {
      toast.error(t("libraries.copyFailed"));
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("logins.title")}</h1>
        <p className="text-muted-foreground mt-1 text-sm">{t("logins.subtitle")}</p>
      </div>

      {q.data && !q.data.passwordsReady && <NeedsDbUpdate />}

      <div className="bg-card shadow-soft flex min-h-12 items-center gap-2 rounded-full px-4">
        <Search className="text-muted-foreground size-4" strokeWidth={1.75} aria-hidden />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("logins.search")}
          aria-label={t("logins.search")}
          className="min-h-11 flex-1 bg-transparent text-[15px] outline-none"
        />
      </div>
      <div className="flex gap-2">
        {(["all", "owner", "staff"] as const).map((w) => (
          <button
            key={w}
            type="button"
            aria-pressed={who === w}
            onClick={() => setWho(w)}
            className={cn(
              "min-h-10 rounded-full px-4 text-sm font-semibold",
              who === w ? "bg-primary text-primary-foreground" : "bg-card shadow-soft",
            )}
          >
            {t(`logins.who.${w}`)}
          </button>
        ))}
      </div>

      {q.isLoading &&
        Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 rounded-[20px]" />)}
      {q.isError && (
        <div className="bg-card shadow-soft rounded-[20px] px-6 py-8 text-center">
          <p className="text-destructive text-sm">
            {t(`libraries.err.${ownerErrorCode(q.error)}`)}
          </p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => q.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </div>
      )}
      {q.data && rows.length === 0 && (
        <p className="bg-card shadow-soft text-muted-foreground rounded-[20px] px-6 py-10 text-center text-sm">
          {t("logins.empty")}
        </p>
      )}

      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.userId} className="bg-card shadow-soft rounded-[20px] p-4">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-semibold">{r.name || r.mobile}</p>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[11px] font-bold uppercase",
                      r.role === "owner" ? "bg-primary/15 text-primary" : "bg-muted",
                    )}
                  >
                    {t(`logins.role.${r.role}`)}
                  </span>
                  {r.mustChange && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                      {t("logins.mustChange")}
                    </span>
                  )}
                </div>
                <p className="text-muted-foreground truncate text-sm">
                  {r.library ?? "—"} · {r.mobile}
                </p>
              </div>
              <Button
                variant="secondary"
                className="min-h-10 shrink-0 rounded-full"
                onClick={() => setEditing(r)}
              >
                <Pencil className="size-4" strokeWidth={1.75} aria-hidden />
                {t("logins.edit")}
              </Button>
            </div>
            <div className="bg-muted mt-3 flex items-center gap-2 rounded-xl px-3 py-2">
              <KeyRound
                className="text-muted-foreground size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden
              />
              {r.password ? (
                <>
                  <span className="min-w-0 flex-1 truncate font-mono text-[15px] font-semibold">
                    {shown[r.userId] ? r.password : "••••••••"}
                  </span>
                  <button
                    type="button"
                    aria-label={shown[r.userId] ? t("resetPw.hide") : t("resetPw.show")}
                    onClick={() => setShown((s) => ({ ...s, [r.userId]: !s[r.userId] }))}
                    className="flex size-9 items-center justify-center rounded-full"
                  >
                    {shown[r.userId] ? (
                      <EyeOff className="size-4" strokeWidth={1.75} aria-hidden />
                    ) : (
                      <Eye className="size-4" strokeWidth={1.75} aria-hidden />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={t("logins.copy")}
                    onClick={() => void copy(r.password!)}
                    className="flex size-9 items-center justify-center rounded-full"
                  >
                    <Copy className="size-4" strokeWidth={1.75} aria-hidden />
                  </button>
                </>
              ) : (
                <span className="text-muted-foreground flex-1 text-xs">
                  {t("logins.ownPassword")}
                </span>
              )}
            </div>
            {r.lastChangeAt && r.lastChangeBy && (
              <p className="mt-2 flex flex-wrap items-center gap-1.5 px-1 text-xs">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 font-bold",
                    r.lastChangeBy === "self"
                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                      : "bg-primary/15 text-primary",
                  )}
                >
                  {t(`logins.changedBy.${r.lastChangeBy}`)}
                </span>
                <span className="text-muted-foreground">
                  {t("logins.lastUpdate", {
                    when: formatChangeTime(r.lastChangeAt, i18n.language),
                  })}
                </span>
              </p>
            )}
          </li>
        ))}
      </ul>

      <EditLoginDialog row={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

function EditLoginDialog({ row, onClose }: { row: LoginRow | null; onClose: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const callSet = useServerFn(setLoginPassword);
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(true);
  const [mustChange, setMustChange] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (!row) return;
    setPassword("");
    setShow(true);
    setMustChange(true);
    setError(null);
    setDone(null);
  }, [row]);

  const message =
    row && done
      ? t("logins.message", {
          mobile: row.mobile,
          password: done,
          url: typeof window === "undefined" ? "" : window.location.origin,
        }) + (mustChange ? `\n${t("resetPw.messageChange")}` : "")
      : "";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!row) return;
    if (password.trim() && password.trim().length < 8)
      return setError(t("libraries.err.LP_WEAK_PASSWORD"));
    setBusy(true);
    setError(null);
    try {
      const res = await callSet({
        data: {
          accessToken: await token(),
          userId: row.userId,
          password: password.trim(),
          mustChange,
        },
      });
      setDone(res.password);
      toast(t("resetPw.done"));
      await qc.invalidateQueries({ queryKey: ["admin-logins"] });
    } catch (err) {
      setError(t(`libraries.err.${ownerErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        {done ? (
          <>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("resetPw.doneTitle")}</DialogTitle>
              <DialogDescription>{t("logins.doneHelp")}</DialogDescription>
            </DialogHeader>
            <div className="bg-muted rounded-xl p-4">
              <p className="text-muted-foreground text-xs">{t("login.mobile")}</p>
              <p className="font-mono text-lg font-semibold">{row?.mobile}</p>
              <p className="text-muted-foreground mt-2 text-xs">{t("resetPw.label")}</p>
              <p className="font-mono text-lg font-semibold break-all">{done}</p>
            </div>
            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={() =>
                  void navigator.clipboard
                    ?.writeText(message)
                    .then(() => toast(t("libraries.copied")))
                }
              >
                <Copy className="size-4" aria-hidden />
                {t("logins.copy")}
              </Button>
              {row && (
                <Button asChild className="min-h-11 rounded-full">
                  <a href={whatsappUrl(row.mobile, message)} target="_blank" rel="noopener">
                    <MessageCircle className="size-4" aria-hidden />
                    WhatsApp
                  </a>
                </Button>
              )}
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{t("logins.editTitle", { name: row?.name || row?.mobile })}</DialogTitle>
              <DialogDescription>{t("logins.editHelp")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <label htmlFor="lg-pw" className="text-sm font-medium">
                {t("resetPw.label")}
              </label>
              <div className="relative">
                <Input
                  id="lg-pw"
                  type={show ? "text" : "password"}
                  value={password}
                  maxLength={72}
                  autoComplete="new-password"
                  placeholder={t("resetPw.placeholder")}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-11 pr-12"
                />
                <button
                  type="button"
                  aria-label={show ? t("resetPw.hide") : t("resetPw.show")}
                  onClick={() => setShow((v) => !v)}
                  className="absolute top-0 right-0 flex size-11 items-center justify-center"
                >
                  {show ? (
                    <EyeOff className="size-4" aria-hidden />
                  ) : (
                    <Eye className="size-4" aria-hidden />
                  )}
                </button>
              </div>
            </div>
            <label className="flex items-start gap-3 text-sm">
              <Checkbox checked={mustChange} onCheckedChange={(v) => setMustChange(v === true)} />
              {t("logins.mustChangeLabel")}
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
                onClick={onClose}
                disabled={busy}
              >
                {t("students.cancel")}
              </Button>
              <Button type="submit" className="min-h-11 rounded-full" disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {t("resetPw.submit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
