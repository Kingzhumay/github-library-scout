import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatINR } from "@/lib/booking-helpers";
import { parseUpiQr, upiPayFromQr } from "@/lib/upi-qr";

/** upi://pay link any UPI app (GPay, PhonePe, Paytm) opens with the amount filled in. */
function upiLink(p: { upiId: string; payee: string; amount?: number; note?: string }) {
  const q = new URLSearchParams({ pa: p.upiId.trim(), pn: p.payee.trim().slice(0, 40), cu: "INR" });
  if (p.amount && p.amount > 0) q.set("am", p.amount.toFixed(2));
  if (p.note) q.set("tn", p.note.slice(0, 60));
  return `upi://pay?${q.toString()}`;
}

/**
 * The library's UPI QR. Uses the owner's own uploaded QR (branches.upi_qr) when set,
 * else one made from the UPI ID. Shows the amount when given.
 */
export function UpiQr({
  upiId,
  qr,
  payee,
  amount,
  note,
  size = 176,
}: {
  upiId: string | null | undefined;
  /** Text inside the owner's own QR (upi://pay?...). */
  qr?: string | null | undefined;
  payee: string;
  amount?: number | undefined;
  note?: string | undefined;
  size?: number;
}) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  const own = parseUpiQr(qr);
  const shownId = own?.pa ?? upiId ?? "";
  const link = own
    ? upiPayFromQr(own.payload, { amount, note })
    : upiId
      ? upiLink({ upiId, payee, amount: amount ?? 0, note: note ?? "" })
      : "";

  useEffect(() => {
    if (!link) return setSrc(null);
    let live = true;
    // Loaded only in the browser; the QR is drawn on the device.
    import("qrcode")
      .then((m) =>
        m.default.toDataURL(link, { width: size * 2, margin: 1, errorCorrectionLevel: "M" }),
      )
      .then((url) => live && setSrc(url))
      .catch(() => live && setSrc(null));
    return () => {
      live = false;
    };
  }, [link, size]);

  if (!shownId) return null;
  return (
    <figure className="bg-background mx-auto flex w-fit flex-col items-center gap-1 rounded-2xl border p-3">
      {src ? (
        <img src={src} width={size} height={size} alt={t("feePlans.qrAlt", { upi: shownId })} />
      ) : (
        <div style={{ width: size, height: size }} className="bg-muted animate-pulse rounded-lg" />
      )}
      <figcaption className="text-center text-xs">
        {amount && amount > 0 ? (
          <span className="block text-base font-semibold">{formatINR(amount)}</span>
        ) : null}
        <span className="text-muted-foreground">{shownId}</span>
        {own?.pn ? <span className="text-muted-foreground block">{own.pn}</span> : null}
      </figcaption>
    </figure>
  );
}
