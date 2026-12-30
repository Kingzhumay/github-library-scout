import { describe, expect, it, vi } from "vitest";
import {
  b64urlDecode,
  b64urlEncode,
  deliverPush,
  deriveContentKeys,
  encryptPayload,
  generateVapidKeys,
  isPublicKey,
  vapidAuthorization,
} from "@/lib/web-push";

/** A fake phone: its own ECDH key pair + auth secret, and the matching decrypt. */
async function fakePhone() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const target = {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: b64urlEncode(pub),
    auth: b64urlEncode(auth),
  };
  async function decrypt(body: Uint8Array): Promise<string> {
    const salt = body.slice(0, 16);
    const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
    expect(rs).toBe(4096);
    const idlen = body[20] ?? 0;
    const asPublic = body.slice(21, 21 + idlen);
    const cipher = body.slice(21 + idlen);
    const asKey = await crypto.subtle.importKey(
      "raw",
      asPublic,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const ecdhSecret = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, pair.privateKey, 256),
    );
    const { cek, nonce } = await deriveContentKeys({
      ecdhSecret,
      authSecret: auth,
      uaPublic: pub,
      asPublic,
      salt,
    });
    const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aes, cipher),
    );
    expect(plain[plain.length - 1]).toBe(2); // last-record delimiter
    return new TextDecoder().decode(plain.slice(0, -1));
  }
  return { target, decrypt };
}

describe("web push (Step 7.1)", () => {
  it("base64url round trip", () => {
    const b = crypto.getRandomValues(new Uint8Array(65));
    expect(Array.from(b64urlDecode(b64urlEncode(b)))).toEqual(Array.from(b));
    expect(b64urlEncode(new Uint8Array([251, 255]))).toBe("-_8");
  });

  it("generated VAPID keys have the standard shape", async () => {
    const k = await generateVapidKeys();
    expect(isPublicKey(k.publicKey)).toBe(true);
    expect(b64urlDecode(k.privateKey).length).toBe(32);
    expect(isPublicKey("nope")).toBe(false);
  });

  it("VAPID JWT is signed with our key and names the push service", async () => {
    const k = await generateVapidKeys();
    const header = await vapidAuthorization(
      "https://web.push.apple.com/abc",
      { ...k, subject: "mailto:owner@example.com" },
      1_000_000,
    );
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    expect(m).not.toBeNull();
    const [, h, c, s, pub] = m as unknown as string[];
    expect(pub).toBe(k.publicKey);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c ?? "")));
    expect(claims).toEqual({
      aud: "https://web.push.apple.com",
      exp: 1_000_000 + 43200,
      sub: "mailto:owner@example.com",
    });
    const verifyKey = await crypto.subtle.importKey(
      "raw",
      b64urlDecode(k.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verifyKey,
      b64urlDecode(s ?? ""),
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(ok).toBe(true);
  });

  it("only the phone can read the message (encrypt → decrypt)", async () => {
    const phone = await fakePhone();
    const text = JSON.stringify({ title: "LibraryPro", body: "नमस्ते — test ✅" });
    const body = await encryptPayload(phone.target, text);
    expect(await phone.decrypt(body)).toBe(text);
    // a fresh key every time: same text, different bytes
    const again = await encryptPayload(phone.target, text);
    expect(b64urlEncode(again)).not.toBe(b64urlEncode(body));
  });

  it("deliverPush sends one request with the right headers; 410 = gone", async () => {
    const phone = await fakePhone();
    const keys = { ...(await generateVapidKeys()), subject: "https://librarypro.example" };
    const fetcher = vi.fn(
      async (_u: string | URL | Request, _i?: RequestInit) => new Response(null, { status: 201 }),
    );
    const r = await deliverPush(
      phone.target,
      { title: "T", body: "B" },
      keys,
      fetcher as typeof fetch,
    );
    expect(r).toEqual({ ok: true, gone: false, status: 201 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(phone.target.endpoint);
    const h = init?.headers as Record<string, string>;
    expect(h["Content-Encoding"]).toBe("aes128gcm");
    expect(h["TTL"]).toBe("86400");
    expect(h["Authorization"]).toMatch(/^vapid t=/);
    expect(JSON.parse(await phone.decrypt(init?.body as Uint8Array))).toEqual({
      title: "T",
      body: "B",
    });

    fetcher.mockResolvedValueOnce(new Response(null, { status: 410 }));
    expect(
      (await deliverPush(phone.target, { title: "T", body: "B" }, keys, fetcher as typeof fetch))
        .gone,
    ).toBe(true);
  });

  it("bad subscription keys are refused before any call", async () => {
    await expect(
      encryptPayload({ endpoint: "https://x.example", p256dh: "abc", auth: "def" }, "hi"),
    ).rejects.toThrow("LP_BAD_SUBSCRIPTION");
  });
});
