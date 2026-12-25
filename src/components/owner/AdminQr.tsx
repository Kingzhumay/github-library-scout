import { useTranslation } from "react-i18next";
import { ADMIN_UPI } from "@/lib/home-helpers";

/** The Super Admin's own UPI QR (public/admin-upi-qr.jpg) with "Scan to pay". */
export function AdminQr() {
  const { t } = useTranslation();
  return (
    <figure className="mx-auto w-full max-w-[240px] text-center">
      <img
        src="/admin-upi-qr.jpg"
        alt={t("home.pay.qrAlt", { upi: ADMIN_UPI.upi })}
        width={500}
        height={607}
        loading="lazy"
        className="w-full rounded-2xl bg-white shadow-soft"
      />
      <figcaption className="mt-2 text-sm font-semibold">{t("home.pay.scan")}</figcaption>
    </figure>
  );
}
