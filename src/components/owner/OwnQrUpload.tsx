import { useQueryClient } from "@tanstack/react-query";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { BranchRow } from "@/lib/branch-context";
import { isMissingColumn } from "@/lib/db-errors";
import { readQrFromFile } from "@/lib/read-qr";
import { setupErrorCode } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import { parseUpiQr } from "@/lib/upi-qr";
import { showSaveError } from "@/lib/save-guard";

/**
 * Step 13E-2b: owner uploads the QR their bank / UPI app gave them. The QR is read on the
 * phone (nothing is uploaded anywhere); its text is saved in branches.upi_qr and the UPI ID
 * inside it in branches.upi_id, so every payment screen shows the owner's own QR.
 */
export function OwnQrUpload({ branch, canEdit }: { branch: BranchRow; canEdit: boolean }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Column missing = the 20261225190000_branch_upi_qr migration hasn't run yet.
  if (branch.upi_qr === undefined) {
    return <p className="text-muted-foreground text-xs">{t("ownQr.needsUpdate")}</p>;
  }
  const own = parseUpiQr(branch.upi_qr);

  const save = async (patch: { upi_qr: string | null; upi_id?: string }) => {
    const supabase = getSupabase();
    if (!supabase) return false;
    const { error: err } = await supabase.from("branches").update(patch).eq("id", branch.id);
    if (err) {
      setError(
        isMissingColumn(err, "upi_qr")
          ? t("ownQr.needsUpdate")
          : t(`setup.err.${setupErrorCode(err)}`),
      );
      return false;
    }
    await qc.invalidateQueries({ queryKey: ["branches"] });
    return true;
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const text = await readQrFromFile(file);
      if (!text) return setError(t("ownQr.notFound"));
      const parsed = parseUpiQr(text);
      if (!parsed) return setError(t("ownQr.notUpi"));
      if (await save({ upi_qr: parsed.payload, upi_id: parsed.pa })) {
        toast(t("ownQr.saved", { upi: parsed.pa }));
      }
    } catch {
      setError(t("ownQr.notFound"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      setError(null);
      if (await save({ upi_qr: null })) toast(t("ownQr.removed"));
      setBusy(false);
    } catch (err) {
      showSaveError(err, () => void remove());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-muted/60 space-y-2 rounded-2xl p-3">
      <p className="text-sm font-medium">{own ? t("ownQr.inUse") : t("ownQr.title")}</p>
      <p className="text-muted-foreground text-xs">
        {own ? t("ownQr.inUseHelp") : t("ownQr.help")}
      </p>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void onFile(e)}
          />
          <Button
            type="button"
            variant={own ? "outline" : "default"}
            disabled={busy}
            onClick={() => input.current?.click()}
            className="min-h-11 rounded-full"
          >
            {busy ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <ImageUp strokeWidth={1.75} aria-hidden />
            )}
            {own ? t("ownQr.change") : t("ownQr.upload")}
          </Button>
          {own && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void remove()}
              className="text-destructive min-h-11 rounded-full"
            >
              <Trash2 strokeWidth={1.75} aria-hidden />
              {t("ownQr.remove")}
            </Button>
          )}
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
