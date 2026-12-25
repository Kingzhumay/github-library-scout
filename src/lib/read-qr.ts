/** Browser only: read the text inside a QR code photo / screenshot, on the device. */
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("LP_QR_IMAGE"));
    };
    img.src = url;
  });
}

/** Text in the QR, or null when no QR could be read. Throws LP_QR_IMAGE for a non-image. */
export async function readQrFromFile(file: File): Promise<string | null> {
  const [{ default: jsQR }, img] = await Promise.all([import("jsqr"), loadImage(file)]);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  // Big photos are slow and small QRs get lost when shrunk; try a few sizes.
  for (const max of [1000, 1600, 600]) {
    const scale = Math.min(1, max / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    canvas.width = cw;
    canvas.height = ch;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    const { data } = ctx.getImageData(0, 0, cw, ch);
    const hit = jsQR(data, cw, ch, { inversionAttempts: "attemptBoth" });
    if (hit?.data) return hit.data;
    if (scale === 1) break;
  }
  return null;
}
