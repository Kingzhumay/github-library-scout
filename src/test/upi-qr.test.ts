import { describe, expect, it } from "vitest";
import { parseUpiQr, upiPayFromQr } from "@/lib/upi-qr";

describe("parseUpiQr", () => {
  it("reads pa and pn", () => {
    const p = parseUpiQr(" upi://pay?pa=shop.lib@okaxis&pn=Shiv%20Library&mc=5411 ");
    expect(p).toEqual({
      payload: "upi://pay?pa=shop.lib@okaxis&pn=Shiv%20Library&mc=5411",
      pa: "shop.lib@okaxis",
      pn: "Shiv Library",
    });
  });
  it("accepts upper-case scheme and encoded @", () => {
    expect(parseUpiQr("UPI://pay?pa=abc%40ybl")?.pa).toBe("abc@ybl");
  });
  it("rejects non-UPI and broken QRs", () => {
    expect(parseUpiQr("https://example.com")).toBeNull();
    expect(parseUpiQr("upi://pay?pn=NoId")).toBeNull();
    expect(parseUpiQr("upi://pay?pa=bad")).toBeNull();
    expect(parseUpiQr("")).toBeNull();
    expect(parseUpiQr(`upi://pay?pa=a@b&x=${"y".repeat(1000)}`)).toBeNull();
  });
});

describe("upiPayFromQr", () => {
  it("adds amount, note and currency, keeps the rest as is", () => {
    expect(
      upiPayFromQr("upi://pay?pa=a.b@ok&pn=Lib%20X&am=5", { amount: 700, note: "Ravi K" }),
    ).toBe("upi://pay?pa=a.b@ok&pn=Lib%20X&am=700.00&tn=Ravi%20K&cu=INR");
  });
  it("no amount → only currency added", () => {
    expect(upiPayFromQr("upi://pay?pa=a.b@ok&cu=INR")).toBe("upi://pay?pa=a.b@ok&cu=INR");
  });
  it("signed merchant QR is not changed", () => {
    const s = "upi://pay?pa=m@hdfc&am=10&sign=XYZ";
    expect(upiPayFromQr(s, { amount: 500 })).toBe(s);
  });
});
