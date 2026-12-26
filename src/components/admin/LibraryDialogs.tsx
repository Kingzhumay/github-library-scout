import { useEffect, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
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
import { extendFrom, formatDate, libraryStatus, type LibraryRow } from "@/lib/admin-data";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { OrgLogoPicker } from "@/components/admin/OrgLogoPicker";
import { useOrgLogos, useSaveOrgLogo } from "@/lib/org-logo";
import { toast } from "sonner";
import { PaymentFields } from "@/components/admin/PaymentFields";
import { DEFAULT_PAYMENT, normalizePayment, type PaymentDraft } from "@/lib/income-helpers";
export type ExtendPayment = NonNullable<ReturnType<typeof normalizePayment>>;

const dialogClass =
  "bg-card z-[70] max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-lg border-0 shadow-pill";

export function LibraryDetailsDialog({
  library,
  onOpenChange,
  onDelete,
}: {
  library: LibraryRow | null;
  onOpenChange: (open: boolean) => void;
  /** Opens the "type the name" delete confirm (Step 13C-3). */
  onDelete?: (library: LibraryRow) => void;
}) {
  const { t, i18n } = useTranslation();
  const logos = useOrgLogos(!!library);
  const saveLogo = useSaveOrgLogo();
  const [savingLogo, setSavingLogo] = useState(false);
  const rows: [string, string][] = library
    ? [
        ["libraries.name", library.name],
        ["libraries.city", library.city || "—"],
        ["libraries.owner", library.owner_name],
        ["libraries.phone", library.phone],
        ["libraries.plan", library.plan ? `${library.plan.name} · ₹${library.plan.price}` : "—"],
        ["libraries.expiry", formatDate(library.plan_expiry, i18n.language)],
        ["libraries.createdOn", formatDate(library.created_at.slice(0, 10), i18n.language)],
      ]
    : [];
  return (
    <Dialog open={!!library} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{library?.name}</DialogTitle>
          <DialogDescription>
            {library && <StatusBadge status={libraryStatus(library)} />}
          </DialogDescription>
        </DialogHeader>
        {library && (
          <section className="grid gap-2" aria-label={t("orgLogo.title")}>
            <p className="text-sm font-semibold">{t("orgLogo.title")}</p>
            <OrgLogoPicker
              value={logos.data?.[library.id] ?? null}
              name={library.name}
              busy={savingLogo}
              onChange={async (logo) => {
                setSavingLogo(true);
                try {
                  await saveLogo(library.id, logo);
                  toast.success(t("orgLogo.saved"));
                } finally {
                  setSavingLogo(false);
                }
              }}
            />
          </section>
        )}
        <dl className="bg-muted grid gap-3 rounded-xl p-4">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground text-xs">{t(label)}</dt>
              <dd className="font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {library && onDelete && (
          <section
            className="border-destructive/30 grid gap-2 rounded-xl border p-4"
            aria-labelledby="library-danger"
          >
            <p id="library-danger" className="text-destructive text-sm font-semibold">
              {t("libraryDelete.zone")}
            </p>
            <p className="text-muted-foreground text-sm">{t("libraryDelete.zoneHelp")}</p>
            <Button
              type="button"
              variant="outline"
              className="text-destructive min-h-11 justify-self-start rounded-full"
              onClick={() => onDelete(library)}
            >
              <Trash2 strokeWidth={1.75} aria-hidden />
              {t("libraryDelete.button")}
            </Button>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function ExtendExpiryDialog({
  library,
  onOpenChange,
  onSave,
}: {
  library: LibraryRow | null;
  onOpenChange: (open: boolean) => void;
  onSave: (library: LibraryRow, expiry: string, payment: ExtendPayment) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [date, setDate] = useState("");
  const [customDays, setCustomDays] = useState("");
  const [payment, setPayment] = useState<PaymentDraft>(DEFAULT_PAYMENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (library) {
      setDate(extendFrom(library.plan_expiry, 30));
      setCustomDays("");
      setPayment(DEFAULT_PAYMENT);
      setError(null);
    }
  }, [library]);

  const save = async () => {
    if (!library) return;
    if (!date) return setError(t("libraries.errExpiry"));
    const pay = normalizePayment(payment);
    if (!pay) return setError(t("income.errAmount"));
    setBusy(true);
    setError(null);
    try {
      await onSave(library, date, pay);
      onOpenChange(false);
    } catch {
      setError(t("libraries.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={!!library} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
        <DialogHeader className="pr-6 text-left">
          <DialogTitle>{t("libraries.extendTitle")}</DialogTitle>
          <DialogDescription>
            {library &&
              t("libraries.currentExpiry", {
                name: library.name,
                date: formatDate(library.plan_expiry, i18n.language),
              })}
          </DialogDescription>
        </DialogHeader>
        <p className="text-muted-foreground text-xs">{t("x26.extend.help")}</p>
        <div className="lp-chip-scroll relative -mx-1 flex gap-2 overflow-x-auto px-1">
          {[1, 3, 7, 15, 30, 90, 180, 365].map((days) => (
            <Button
              key={days}
              type="button"
              variant="outline"
              className="min-h-11 shrink-0 rounded-full"
              onClick={() => library && setDate(extendFrom(library.plan_expiry, days))}
            >
              {t("libraries.plusDays", { days })}
            </Button>
          ))}
        </div>
        <div className="grid gap-2">
          <label htmlFor="extend-days" className="text-sm font-medium">
            {t("x26.extend.customDays")}
          </label>
          <Input
            id="extend-days"
            type="number"
            inputMode="numeric"
            min={1}
            max={3650}
            placeholder="45"
            value={customDays}
            onChange={(e) => {
              setCustomDays(e.target.value);
              const n = Math.floor(Number(e.target.value));
              if (library && n >= 1 && n <= 3650) setDate(extendFrom(library.plan_expiry, n));
            }}
            className="min-h-11 rounded-xl"
          />
        </div>
        <div className="grid gap-2">
          <label htmlFor="extend-date" className="text-sm font-medium">
            {t("libraries.newExpiry")}
          </label>
          <Input
            id="extend-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="min-h-11 rounded-xl"
          />
        </div>
        <PaymentFields idPrefix="extend" value={payment} onChange={setPayment} />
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
            onClick={() => onOpenChange(false)}
          >
            {t("libraries.cancel")}
          </Button>
          <Button onClick={save} disabled={busy} className="min-h-11 rounded-full">
            {busy && <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />}
            {t("libraries.saveExpiry")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
