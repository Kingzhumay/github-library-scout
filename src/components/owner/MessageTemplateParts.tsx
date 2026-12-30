import { useEffect, useRef, useState, type RefObject } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  LIBRARY_PLACEHOLDERS,
  STUDENT_PLACEHOLDERS,
  TEMPLATE_MAX,
  TYPE_NAME_MAX,
  TYPE_NAME_MIN,
  insertAt,
  readMessageSettings,
  type CustomMessageType,
  type ExtraDetail,
} from "@/lib/message-templates";
import { useBranch } from "@/lib/branch-context";
import { dialogClass } from "./BranchSettingsDialog";
import { showSaveError } from "@/lib/save-guard";

/**
 * Tap a chip to put {name}, {late_fee}… where the cursor is in the message box.
 * Student values change for each student; library values come from Branch settings.
 */
export function PlaceholderChips({
  textareaRef,
  value,
  onChange,
  disabled,
  extras,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  /** Library's own details; default = the active branch's saved ones. */
  extras?: ExtraDetail[];
}) {
  const { t } = useTranslation();
  const { branch } = useBranch();
  const own = extras ?? readMessageSettings(branch?.seat_colors).extras;
  // Folded by default so the message box stays clean; open only when needed.
  const [open, setOpen] = useState(false);
  const add = (k: string) => {
    const el = textareaRef.current;
    const { text, cursor } = insertAt(value, `{${k}}`, el?.selectionStart, el?.selectionEnd);
    onChange(text);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(cursor, cursor);
    });
  };
  const group = (
    title: string,
    keys: readonly string[],
    label = (k: string) => t(`msgVars.${k}`),
  ) => (
    <div>
      <p className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
        {title}
      </p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            disabled={disabled}
            onClick={() => add(k)}
            title={`{${k}}`}
            className="border-border hover:bg-muted min-h-9 rounded-full border px-2.5 text-xs font-medium disabled:opacity-50"
          >
            + {label(k)}
          </button>
        ))}
      </div>
    </div>
  );
  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-expanded={false}
        className="text-primary min-h-9 self-start text-left text-xs font-semibold disabled:opacity-50"
      >
        {t("msgVars.showChips")}
      </button>
    );
  }
  return (
    <div className="grid gap-2" aria-label={t("msgVars.insert")}>
      {group(t("msgVars.studentGroup"), STUDENT_PLACEHOLDERS)}
      {group(t("msgVars.libraryGroup"), LIBRARY_PLACEHOLDERS)}
      {own.length > 0 &&
        group(
          t("msgVars.ownGroup"),
          own.map((x) => x.key),
          (k) => own.find((x) => x.key === k)?.label ?? k,
        )}
      <button
        type="button"
        onClick={() => setOpen(false)}
        aria-expanded
        className="text-muted-foreground min-h-9 self-start text-left text-xs font-semibold"
      >
        {t("msgVars.hideChips")}
      </button>
    </div>
  );
}

/** Add or edit one of the owner's own message types (name + text). */
export function CustomTypeDialog({
  open,
  initial,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  /** Existing type to edit; null = new type (text may be prefilled). */
  initial: (Partial<CustomMessageType> & { text?: string }) | null;
  onClose: () => void;
  onSave: (v: { name: string; text: string }) => Promise<string | null>;
  onDelete?: () => Promise<string | null>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? "");
    setText(initial?.text ?? "");
    setError(null);
    setConfirmDelete(false);
    // Reset only when the dialog opens, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    try {
      setError(null);
      const err = await fn();
      setBusy(false);
      if (err) setError(t(err));
      else onClose();
    } catch (err) {
      showSaveError(err, () => void run(fn));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    if (name.trim().length < TYPE_NAME_MIN) return setError(t("msgTypes.nameShort"));
    if (!text.trim()) return setError(t("msgTypes.textEmpty"));
    void run(() => onSave({ name: name.trim(), text: text.trim() }));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>
            {initial?.id ? t("msgTypes.editTitle") : t("msgTypes.addTitle")}
          </DialogTitle>
          <DialogDescription>{t("msgTypes.dialogHelp")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <label htmlFor="mt-name" className="text-sm font-medium">
              {t("msgTypes.name")}
            </label>
            <Input
              id="mt-name"
              value={name}
              maxLength={TYPE_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("msgTypes.namePlaceholder")}
              className="min-h-11 rounded-xl"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="mt-text" className="text-sm font-medium">
              {t("msgTypes.text")}
            </label>
            <Textarea
              id="mt-text"
              ref={ref}
              rows={6}
              value={text}
              maxLength={TEMPLATE_MAX}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("msgTypes.textPlaceholder")}
              className="rounded-xl text-sm"
            />
          </div>
          <PlaceholderChips textareaRef={ref} value={text} onChange={setText} disabled={busy} />
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          {onDelete && initial?.id ? (
            confirmDelete ? (
              <Button
                type="button"
                variant="destructive"
                disabled={busy}
                onClick={() => void run(onDelete)}
                className="min-h-11 rounded-full"
              >
                {t("msgTypes.deleteSure")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
                className="text-destructive min-h-11 rounded-full"
              >
                <Trash2 className="size-4" aria-hidden />
                {t("msgTypes.delete")}
              </Button>
            )
          ) : (
            <span className="hidden sm:block" />
          )}
          <Button type="button" onClick={save} disabled={busy} className="min-h-11 rounded-full">
            {busy && <Loader2 className="animate-spin" aria-hidden />}
            {t("setup.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
