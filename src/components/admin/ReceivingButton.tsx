import { QrCode } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { ReceivingCard } from "./ReceivingCard";

/** 27 Dec: "Pay here" button (Libraries + Payments headers) → popup with the receiving UPI QR. */
export function ReceivingButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={className ?? "min-h-11 rounded-full px-4"}
        onClick={() => setOpen(true)}
      >
        <QrCode strokeWidth={1.75} aria-hidden />
        {t("sa27.payHere")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("sa27.payHere")}</DialogTitle>
            <DialogDescription>{t("sa27.payHereHelp")}</DialogDescription>
          </DialogHeader>
          <ReceivingCard />
        </DialogContent>
      </Dialog>
    </>
  );
}
