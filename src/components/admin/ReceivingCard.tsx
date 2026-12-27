import { BadgeCheck, Copy, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AdminQr } from "@/components/owner/AdminQr";
import { whatsappUrl } from "@/lib/booking-helpers";
import { ADMIN_UPI } from "@/lib/home-helpers";

/** Super Admin's own UPI QR + ID (where library owners pay). Shown on /admin/payments. */
export function ReceivingCard() {
  const { t } = useTranslation();
  const copy = () => {
    void navigator.clipboard?.writeText(ADMIN_UPI.upi).then(
      () => toast.success(t("home.pay.copied")),
      () => toast.error(t("income.copyFailed")),
    );
  };
  const share = t("income.shareText", { name: ADMIN_UPI.name, upi: ADMIN_UPI.upi });
  return (
    <section className="bg-card shadow-soft rounded-[20px] p-5" aria-labelledby="receiving-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="receiving-title" className="font-semibold">
          {ADMIN_UPI.name}
        </h2>
        <span className="bg-brand-gradient text-brand-foreground inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold">
          <BadgeCheck className="size-3.5" strokeWidth={1.75} aria-hidden />
          {t("income.receivingBadge")}
        </span>
      </div>
      <div className="mt-4">
        <AdminQr />
      </div>
      <div className="bg-muted mt-4 flex items-center justify-between gap-2 rounded-xl p-3">
        <div className="min-w-0">
          <p className="text-muted-foreground text-xs">{t("home.pay.upi")}</p>
          <p className="truncate font-semibold">{ADMIN_UPI.upi}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 shrink-0 rounded-full"
          onClick={copy}
          aria-label={t("home.pay.copy")}
        >
          <Copy strokeWidth={1.75} aria-hidden />
        </Button>
      </div>
      <Button asChild variant="outline" className="mt-3 min-h-11 rounded-full">
        <a href={whatsappUrl(null, share)} target="_blank" rel="noreferrer">
          <MessageCircle strokeWidth={1.75} aria-hidden />
          {t("income.share")}
        </a>
      </Button>
    </section>
  );
}
