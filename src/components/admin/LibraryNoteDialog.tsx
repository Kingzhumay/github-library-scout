import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { LibraryRow } from "@/lib/admin-data";
import { saveLibraryNote, type LibraryNote } from "@/lib/library-insights-queries";

const dialogClass =
  "bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill";

/** Super Admin → library card → Note: one short follow-up note + optional date. */
export function LibraryNoteDialog({
  library,
  note,
  onOpenChange,
}: {
  library: LibraryRow | null;
  note: LibraryNote | undefined;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!library) return;
    setText(note?.note ?? "");
    setDate(note?.follow_up_on ?? "");
  }, [library, note]);

  const save = async (clear: boolean) => {
    if (!library) return;
    setBusy(true);
    try {
      await saveLibraryNote(library.id, clear ? "" : text, clear ? null : date || null);
      await queryClient.invalidateQueries({ queryKey: ["libraries", "notes"] });
      toast(t(clear ? "sa27.note.cleared" : "sa27.note.saved"));
      onOpenChange(false);
    } catch (err) {
      toast.error(
        t(
          err instanceof Error && err.message === "LP_MIGRATION_PENDING"
            ? "sa27.migrationPending"
            : "libraries.saveFailed",
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void save(false);
  };

  return (
    <Dialog open={!!library} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <form onSubmit={onSubmit} className="grid gap-4">
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("sa27.note.title", { name: library?.name ?? "" })}</DialogTitle>
            <DialogDescription>{t("sa27.note.help")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="lib-note">{t("sa27.note.label")}</Label>
            <Textarea
              id="lib-note"
              value={text}
              maxLength={300}
              rows={3}
              placeholder={t("sa27.note.placeholder")}
              onChange={(e) => setText(e.target.value)}
            />
            <p className="text-muted-foreground text-right text-xs">{text.length}/300</p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="lib-note-date">{t("sa27.note.date")}</Label>
            <Input
              id="lib-note-date"
              type="date"
              value={date}
              className="min-h-11"
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            {note && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                className="text-destructive min-h-11 rounded-full"
                onClick={() => void save(true)}
              >
                {t("sa27.note.clear")}
              </Button>
            )}
            <Button type="submit" disabled={busy} className="min-h-11 rounded-full">
              {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
              {t("sa27.note.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
