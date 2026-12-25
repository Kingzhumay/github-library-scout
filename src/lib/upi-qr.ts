/**
 * Library's own UPI QR (Step 13E-2b). The owner uploads a photo / screenshot of the QR
 * their bank or UPI app gave them; the app reads the QR on the device and keeps the text
 * inside it (`upi://pay?pa=...`) in branches.upi_qr. The QR shown to students is drawn
 * again from that same text, so it pays the same account, with the amount added when the
 * QR allows it (signed merchant QRs are shown exactly as they are).
 */

export const UPI_ID_RE = /^[\w.-]{2,}@[\w.-]{2,}$/;
export const UPI_QR_MAX = 1000;

export type ParsedUpiQr = { payload: string; pa: string; pn: string };

function splitQuery(payload: string): { head: string; pairs: string[] } {
  const i = payload.indexOf("?");
  return {
    head: i < 0 ? payload : payload.slice(0, i),
    pairs:
      i < 0
        ? []
        : payload
            .slice(i + 1)
            .split("&")
            .filter(Boolean),
  };
}

function keyOf(pair: string): string {
  const k = pair.split("=")[0] ?? "";
  try {
    return decodeURIComponent(k).toLowerCase();
  } catch {
    return k.toLowerCase();
  }
}

function valueOf(pairs: string[], key: string): string {
  const p = pairs.find((x) => keyOf(x) === key);
  if (!p) return "";
  const raw = p.slice(p.indexOf("=") + 1).replace(/\+/g, " ");
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

/** Text read from a QR → UPI details, or null when it isn't a UPI payment QR. */
export function parseUpiQr(text: string | null | undefined): ParsedUpiQr | null {
  const payload = (text ?? "").trim();
  if (!payload || payload.length > UPI_QR_MAX) return null;
  if (!/^upi:\/\/pay\?/i.test(payload)) return null;
  const { pairs } = splitQuery(payload);
  const pa = valueOf(pairs, "pa");
  if (!UPI_ID_RE.test(pa)) return null;
  return { payload, pa, pn: valueOf(pairs, "pn") };
}

/** Same QR text with the amount (and a note) added, for "Pay ₹X". Signed QRs stay as they are. */
export function upiPayFromQr(
  payload: string,
  opts: { amount?: number | undefined; note?: string | undefined } = {},
): string {
  const { head, pairs } = splitQuery(payload.trim());
  if (pairs.some((p) => keyOf(p) === "sign")) return payload.trim();
  const amount = opts.amount && opts.amount > 0 ? opts.amount : 0;
  const note = (opts.note ?? "").trim().slice(0, 60);
  const keep = pairs.filter((p) => {
    const k = keyOf(p);
    if (amount && k === "am") return false;
    if (note && k === "tn") return false;
    return true;
  });
  if (amount) keep.push(`am=${amount.toFixed(2)}`);
  if (note) keep.push(`tn=${encodeURIComponent(note)}`);
  if (!keep.some((p) => keyOf(p) === "cu")) keep.push("cu=INR");
  return `${head}?${keep.join("&")}`;
}
