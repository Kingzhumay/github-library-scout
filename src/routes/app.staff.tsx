import { createFileRoute } from "@tanstack/react-router";
import {
  Camera,
  Check,
  Copy,
  ImageOff,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  UserCog,
} from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { UpgradeCard } from "@/components/owner/HomeDialogs";
import { whatsappUrl } from "@/lib/booking-helpers";
import { useBranch, type BranchRow } from "@/lib/branch-context";
import { MOBILE_RE } from "@/lib/owner-credentials";
import {
  DEFAULT_STAFF_PERMS,
  STAFF_PERMS,
  branchSummary,
  staffErrorCode,
  type StaffCredentials,
  type StaffMember,
  type StaffPerms,
} from "@/lib/staff-helpers";
import { useStaffActions, useStaffList } from "@/lib/staff-queries";

export const Route = createFileRoute("/app/staff")({
  head: () => ({
    meta: [
      { title: "Staff | LibraryPro" },
      { name: "description", content: "Add staff logins and choose what each one can do." },
      { property: "og:title", content: "Staff | LibraryPro" },
      { property: "og:description", content: "Add staff logins and choose what each one can do." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

type Editing = { mode: "add" } | { mode: "edit"; member: StaffMember };

function Page() {
  const { t } = useTranslation();
  const { isOwner, limits, branches, isLoading, role, viewAs } = useBranch();
  const allowed = isOwner && limits.staff;
  const list = useStaffList(allowed);
  const actions = useStaffActions();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<StaffMember | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState<StaffMember | null>(null);
  const [resetCreds, setResetCreds] = useState<StaffCredentials | null>(null);
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const photoTarget = useRef<string | null>(null);

  if (isLoading || !role) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 rounded-[20px]" />
        <Skeleton className="h-24 rounded-[20px]" />
      </div>
    );
  }

  if (!isOwner) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <Lock className="text-primary mx-auto size-10" strokeWidth={1.75} aria-hidden />
        <h1 className="mt-3 text-xl font-bold tracking-tight">{t("staff.title")}</h1>
        <p className="text-muted-foreground mt-2 text-sm">{t("staff.ownerOnly")}</p>
      </section>
    );
  }

  if (!limits.staff) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">{t("staff.title")}</h1>
        <UpgradeCard title={t("staff.upgradeTitle")} help={t("staff.upgradeHelp")} />
      </div>
    );
  }

  const members = list.data ?? [];

  const confirmRemove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await actions.remove(removing.userId);
      toast.success(t("staff.removed"));
      setRemoving(null);
    } catch (err) {
      toast.error(t(`staff.err.${staffErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    if (!resetting) return;
    setBusy(true);
    try {
      setResetCreds(await actions.resetPassword(resetting.userId));
      setResetting(null);
    } catch (err) {
      toast.error(t(`staff.err.${staffErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const pickPhoto = (userId: string) => {
    photoTarget.current = userId;
    photoInput.current?.click();
  };

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const userId = photoTarget.current;
    if (!file || !userId) return;
    if (!file.type.startsWith("image/")) return void toast.error(t("students.photo.notImage"));
    setPhotoBusy(userId);
    try {
      await actions.setPhoto(userId, file);
      toast.success(t("staff.photoSaved"));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      toast.error(
        msg.includes("LP_") && !msg.includes("LP_TOO_BIG")
          ? t(`staff.err.${staffErrorCode(err)}`)
          : t("students.photo.compressFailed"),
      );
    } finally {
      setPhotoBusy(null);
    }
  };

  const removePhoto = async (userId: string) => {
    setPhotoBusy(userId);
    try {
      await actions.removePhoto(userId);
      toast.success(t("staff.photoRemoved"));
    } catch (err) {
      toast.error(t(`staff.err.${staffErrorCode(err)}`));
    } finally {
      setPhotoBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={onPhoto}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{t("staff.title")}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t("staff.count", { count: members.length })}
          </p>
        </div>
        {limits.writable && (
          <Button
            className="min-h-11 rounded-full px-5"
            onClick={() => setEditing({ mode: "add" })}
          >
            <Plus strokeWidth={1.75} aria-hidden />
            {t("staff.add")}
          </Button>
        )}
      </div>

      {!limits.writable && (
        <p className="bg-muted rounded-xl px-4 py-3 text-sm">
          {viewAs ? t("setup.viewOnly") : t("setup.locked")}
        </p>
      )}

      {list.isLoading &&
        Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-28 rounded-[20px]" />)}
      {list.isError && (
        <p className="text-destructive text-sm">{t(`staff.err.${staffErrorCode(list.error)}`)}</p>
      )}

      {!list.isLoading && !list.isError && members.length === 0 && (
        <section className="bg-card shadow-soft flex flex-col items-center rounded-[20px] px-6 py-14 text-center">
          <div className="bg-muted mb-5 flex size-16 items-center justify-center rounded-full">
            <UserCog className="size-7" strokeWidth={1.75} aria-hidden />
          </div>
          <h2 className="text-lg font-semibold">{t("staff.empty")}</h2>
          <p className="text-muted-foreground mt-2 max-w-sm text-sm">{t("staff.emptyHelp")}</p>
        </section>
      )}

      <ul className="grid gap-3">
        {members.map((m) => {
          const sum = branchSummary(m.branchIds, branches);
          const on = STAFF_PERMS.filter((k) => m.perms[k]);
          return (
            <li key={m.userId} className="bg-card shadow-soft rounded-[20px] p-4">
              <div className="flex items-start gap-3">
                <div className="bg-brand-gradient text-brand-foreground relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full">
                  {m.thumbUrl ? (
                    <img
                      src={m.thumbUrl}
                      alt={t("staff.photoOf", { mobile: m.mobile })}
                      className="size-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    <UserCog className="size-5" strokeWidth={1.75} aria-hidden />
                  )}
                  {photoBusy === m.userId && (
                    <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <Loader2 className="size-4 animate-spin text-white" aria-hidden />
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">+91 {m.mobile || "—"}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    <span className="bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[11px] font-semibold">
                      {sum.all
                        ? t("staff.allBranches")
                        : sum.names.join(", ") || t("staff.noBranch")}
                    </span>
                    {m.mustChangePassword && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                        {t("staff.firstLogin")}
                      </span>
                    )}
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-11 rounded-full"
                      aria-label={t("staff.actions")}
                    >
                      <MoreVertical strokeWidth={1.75} aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="rounded-xl p-1.5">
                    <DropdownMenuItem
                      className="min-h-11 gap-3 rounded-lg"
                      disabled={!limits.writable}
                      onSelect={() => setEditing({ mode: "edit", member: m })}
                    >
                      <Pencil className="size-4" strokeWidth={1.75} aria-hidden />
                      {t("staff.edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="min-h-11 gap-3 rounded-lg"
                      disabled={!limits.writable || photoBusy === m.userId}
                      onSelect={() => pickPhoto(m.userId)}
                    >
                      <Camera className="size-4" strokeWidth={1.75} aria-hidden />
                      {m.photoUrl ? t("staff.photoChange") : t("staff.photoAdd")}
                    </DropdownMenuItem>
                    {m.photoUrl && (
                      <DropdownMenuItem
                        className="min-h-11 gap-3 rounded-lg"
                        disabled={!limits.writable || photoBusy === m.userId}
                        onSelect={() => void removePhoto(m.userId)}
                      >
                        <ImageOff className="size-4" strokeWidth={1.75} aria-hidden />
                        {t("staff.photoRemove")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      className="min-h-11 gap-3 rounded-lg"
                      disabled={!limits.writable}
                      onSelect={() => setResetting(m)}
                    >
                      <KeyRound className="size-4" strokeWidth={1.75} aria-hidden />
                      {t("staff.resetPassword")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      className="text-destructive min-h-11 gap-3 rounded-lg"
                      onSelect={() => setRemoving(m)}
                    >
                      <Trash2 className="size-4" strokeWidth={1.75} aria-hidden />
                      {t("staff.remove")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {on.length === 0 ? (
                  <span className="text-muted-foreground text-xs">{t("staff.noPerms")}</span>
                ) : (
                  on.map((k) => (
                    <span
                      key={k}
                      className="bg-muted inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium"
                    >
                      <Check className="text-primary size-3" strokeWidth={2.5} aria-hidden />
                      {t(`staff.pill.${k}`)}
                    </span>
                  ))
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <StaffDialog
        editing={editing}
        branches={branches}
        onClose={() => setEditing(null)}
        onCreate={actions.create}
        onUpdate={actions.update}
      />

      <AlertDialog open={!!resetting} onOpenChange={(o) => !o && !busy && setResetting(null)}>
        <AlertDialogContent className="rounded-[20px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("staff.resetTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("staff.resetHelp", { mobile: resetting?.mobile ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="min-h-11 rounded-full" disabled={busy}>
              {t("libraries.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 rounded-full"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void confirmReset();
              }}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t("staff.resetConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!resetCreds} onOpenChange={(o) => !o && setResetCreds(null)}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          {resetCreds && (
            <CredsView
              creds={resetCreds}
              title={t("staff.resetDoneTitle")}
              onDone={() => setResetCreds(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && !busy && setRemoving(null)}>
        <AlertDialogContent className="rounded-[20px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("staff.removeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("staff.removeHelp", { mobile: removing?.mobile ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="min-h-11 rounded-full" disabled={busy}>
              {t("libraries.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 min-h-11 rounded-full"
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                void confirmRemove();
              }}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden />}
              {t("staff.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function StaffDialog({
  editing,
  branches,
  onClose,
  onCreate,
  onUpdate,
}: {
  editing: Editing | null;
  branches: BranchRow[];
  onClose: () => void;
  onCreate: (mobile: string, branchIds: string[], perms: StaffPerms) => Promise<StaffCredentials>;
  onUpdate: (userId: string, branchIds: string[], perms: StaffPerms) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [mobile, setMobile] = useState("");
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [perms, setPerms] = useState<StaffPerms>(DEFAULT_STAFF_PERMS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creds, setCreds] = useState<StaffCredentials | null>(null);

  useEffect(() => {
    if (!editing) return;
    setError(null);
    setCreds(null);
    if (editing.mode === "edit") {
      setMobile(editing.member.mobile);
      setBranchIds(editing.member.branchIds);
      setPerms(editing.member.perms);
    } else {
      setMobile("");
      setBranchIds(branches.length === 1 ? [branches[0]!.id] : []);
      setPerms(DEFAULT_STAFF_PERMS);
    }
  }, [editing, branches]);

  const isEdit = editing?.mode === "edit";

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!isEdit && !MOBILE_RE.test(mobile)) return setError(t("staff.invalid.mobile"));
    if (branchIds.length === 0) return setError(t("staff.invalid.branch"));
    setBusy(true);
    setError(null);
    try {
      if (editing.mode === "edit") {
        await onUpdate(editing.member.userId, branchIds, perms);
        toast.success(t("staff.saved"));
        onClose();
      } else {
        setCreds(await onCreate(mobile, branchIds, perms));
      }
    } catch (err) {
      setError(t(`staff.err.${staffErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  const toggleBranch = (id: string, on: boolean) =>
    setBranchIds((cur) => (on ? [...new Set([...cur, id])] : cur.filter((x) => x !== id)));

  return (
    <Dialog open={!!editing} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        {creds ? (
          <CredsView creds={creds} title={t("staff.createdTitle")} onDone={onClose} />
        ) : (
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <DialogHeader className="pr-6 text-left">
              <DialogTitle>{isEdit ? t("staff.editTitle") : t("staff.addTitle")}</DialogTitle>
              <DialogDescription>{t("staff.formHelp")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <label htmlFor="staff-mobile" className="text-sm font-medium">
                {t("staff.mobile")}
              </label>
              <div className="flex min-w-0 items-center gap-2">
                <span className="bg-muted flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold">
                  +91
                </span>
                <Input
                  id="staff-mobile"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  autoComplete="off"
                  disabled={isEdit}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  className="min-h-11 min-w-0 flex-1 rounded-xl"
                />
              </div>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium">{t("staff.branches")}</legend>
              {branches.map((b) => (
                <label
                  key={b.id}
                  className="bg-muted/60 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3"
                >
                  <Checkbox
                    checked={branchIds.includes(b.id)}
                    onCheckedChange={(v) => toggleBranch(b.id, v === true)}
                  />
                  <span className="truncate text-sm">{b.name}</span>
                </label>
              ))}
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium">{t("staff.permissions")}</legend>
              {STAFF_PERMS.map((k) => (
                <label
                  key={k}
                  htmlFor={`perm-${k}`}
                  className="bg-muted/60 flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{t(`staff.pill.${k}`)}</span>
                    <span className="text-muted-foreground block text-xs">
                      {t(`staff.permHelp.${k}`)}
                    </span>
                  </span>
                  <Switch
                    id={`perm-${k}`}
                    checked={perms[k]}
                    onCheckedChange={(v) => setPerms((p) => ({ ...p, [k]: v }))}
                  />
                </label>
              ))}
            </fieldset>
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
                {t("libraries.cancel")}
              </Button>
              <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
                {busy && <Loader2 className="animate-spin" aria-hidden />}
                {isEdit ? t("staff.save") : t("staff.create")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Mobile + temporary password, shown once, with Copy and WhatsApp share. */
function CredsView({
  creds,
  title,
  onDone,
}: {
  creds: StaffCredentials;
  title: string;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const loginUrl = typeof window !== "undefined" ? `${window.location.origin}/login` : "";
  const credText = t("staff.waMsg", {
    mobile: creds.mobile,
    password: creds.password,
    url: loginUrl,
    interpolation: { escapeValue: false },
  });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(credText);
      setCopied(true);
    } catch {
      toast.error(t("staff.copyFailed"));
    }
  };

  return (
    <div className="space-y-4">
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t("staff.createdHelp")}</DialogDescription>
      </DialogHeader>
      <dl className="bg-muted grid gap-2 rounded-2xl p-4 font-mono text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground font-sans">{t("staff.mobile")}</dt>
          <dd className="font-semibold">{creds.mobile}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground font-sans">{t("staff.password")}</dt>
          <dd className="font-semibold">{creds.password}</dd>
        </div>
      </dl>
      <p className="text-muted-foreground text-xs">{t("staff.changeNote")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="outline" className="min-h-11 w-full rounded-full" onClick={copy}>
          {copied ? <Check aria-hidden /> : <Copy strokeWidth={1.75} aria-hidden />}
          {copied ? t("staff.copied") : t("staff.copy")}
        </Button>
        <Button asChild className="min-h-11 w-full min-w-0 rounded-full">
          <a href={whatsappUrl(creds.mobile, credText)} target="_blank" rel="noreferrer">
            <MessageCircle strokeWidth={1.75} aria-hidden />
            {t("staff.whatsapp")}
          </a>
        </Button>
      </div>
      <Button variant="ghost" className="min-h-11 w-full rounded-full" onClick={onDone}>
        {t("fees.done")}
      </Button>
    </div>
  );
}
