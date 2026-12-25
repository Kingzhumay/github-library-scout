import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LIBRARY_RESTORE_DAYS, deleteLibraryErrorCode, nameMatches } from "@/lib/library-delete";

const dialogClass =
  "bg-card z-[80] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill";

/**
 * Type the library's name to confirm.
 * mode "bin": moves it to the recycle bin (can be restored for 30 days).
 * mode "forever": removes it and all its data for good.
 */
export function DeleteLibraryDialog({
  library,
  mode,
  onOpenChange,
  onConfirm,
}: {
  library: { id: string; name: string } | null;
  mode: "bin" | "forever";
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (library) {
      setTyped("");
      setError(null);
    }
  }, [library]);

  const ok = !!library && nameMatches(typed, library.name);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (err) {
      setError(t(`libraryDelete.err.${deleteLibraryErrorCode(err)}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!library} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>
              {t(mode === "bin" ? "libraryDelete.title" : "libraryDelete.foreverTitle")}
            </DialogTitle>
            <DialogDescription>
              {mode === "bin"
                ? t("libraryDelete.binHelp", { name: library?.name, days: LIBRARY_RESTORE_DAYS })
                : t("libraryDelete.foreverHelp", { name: library?.name })}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <label htmlFor="delete-library-name" className="text-sm font-medium">
              {t("libraryDelete.typeName", { name: library?.name })}
            </label>
            <Input
              id="delete-library-name"
              value={typed}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={library?.name}
              className="min-h-11 rounded-xl"
            />
          </div>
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
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              {t("libraries.cancel")}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={!ok || busy}
              className="min-h-11 rounded-full"
            >
              {busy ? (
                <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
              ) : (
                <Trash2 strokeWidth={1.75} aria-hidden />
              )}
              {t(mode === "bin" ? "libraryDelete.confirm" : "libraryDelete.foreverConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
