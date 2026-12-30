/**
 * Step 7.1 — Web Push with plain WebCrypto (works in the Cloudflare Worker, the browser and
 * Node tests; no Node-only `web-push` package). Two parts:
 *  - VAPID: a short ES256 JWT that proves the push comes from us (RFC 8292).
 *  - Payload encryption "aes128gcm" so only the phone can read the message (RFC 8291).
 * Keys use the usual web-push format: public = base64url of the 65-byte P-256 point,
 * private = base64url of the 32-byte secret. `deliverPush` is reused by the cron (Step 7.2).
 */

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type VapidKeys = { publicKey: string; privateKey: string; subject: string };
export type PushMessage = { title: string; body: string; url?: string; tag?: string };

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(text: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (text.length % 4)) % 4);
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A valid P-256 public point: 65 bytes starting with 0x04. */
export function isPublicKey(text: string): boolean {
  try {
    const b = b64urlDecode(text);
    return b.length === 65 && b[0] === 4;
  } catch {
    return false;
  }
}

/** New VAPID key pair (Super Admin setup screen, made on the phone, never sent anywhere). */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { publicKey: b64urlEncode(raw), privateKey: jwk.d ?? "" };
}

async function signingKey(publicKey: string, privateKey: string): Promise<CryptoKey> {
  const pub = b64urlDecode(publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("LP_BAD_VAPID");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: privateKey,
      x: b64urlEncode(pub.slice(1, 33)),
      y: b64urlEncode(pub.slice(33, 65)),
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** One JWT per push service is reused for ~11 h (saves an ES256 sign per push). */
const jwtCache = new Map<string, { header: string; until: number }>();

async function cachedAuthorization(endpoint: string, keys: VapidKeys): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const id = `${new URL(endpoint).origin}|${keys.publicKey}|${keys.subject}`;
  const hit = jwtCache.get(id);
  if (hit && hit.until > nowSec) return hit.header;
  const header = await vapidAuthorization(endpoint, keys, nowSec);
  if (jwtCache.size > 20) jwtCache.clear();
  jwtCache.set(id, { header, until: nowSec + 11 * 3600 });
  return header;
}

/** `Authorization: vapid t=<jwt>, k=<public key>` for one push service (12 h validity). */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const head = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64urlEncode(
    enc.encode(
      JSON.stringify({ aud: new URL(endpoint).origin, exp: nowSec + 12 * 3600, sub: keys.subject }),
    ),
  );
  const unsigned = `${head}.${claims}`;
  const key = await signingKey(keys.publicKey, keys.privateKey);
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(unsigned)),
  );
  return `vapid t=${unsigned}.${b64urlEncode(sig)}, k=${keys.publicKey}`;
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8),
  );
}

/** The shared content-key and nonce derivation of RFC 8291 (used both ways, so tests can decrypt). */
export async function deriveContentKeys(opts: {
  ecdhSecret: Uint8Array<ArrayBuffer>;
  authSecret: Uint8Array<ArrayBuffer>;
  uaPublic: Uint8Array;
  asPublic: Uint8Array;
  salt: Uint8Array<ArrayBuffer>;
}): Promise<{ cek: Uint8Array<ArrayBuffer>; nonce: Uint8Array<ArrayBuffer> }> {
  const keyInfo = concat(enc.encode("WebPush: info\0"), opts.uaPublic, opts.asPublic);
  const ikm = await hkdf(opts.authSecret, opts.ecdhSecret, keyInfo, 32);
  const cek = await hkdf(opts.salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(opts.salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  return { cek, nonce };
}

/** Encrypt one message for one phone (a single aes128gcm record). */
export async function encryptPayload(
  target: PushTarget,
  text: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = b64urlDecode(target.p256dh);
  const authSecret = b64urlDecode(target.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("LP_BAD_SUBSCRIPTION");
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const local = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256),
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { cek, nonce } = await deriveContentKeys({
    ecdhSecret,
    authSecret,
    uaPublic,
    asPublic,
    salt,
  });
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const padded = concat(enc.encode(text), new Uint8Array([2]));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, padded),
  );
  const rs = new Uint8Array([0, 0, 16, 0]); // record size 4096
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export type PushResult = { ok: boolean; gone: boolean; status: number };

/**
 * Send one push. `gone` = the phone unsubscribed (404 / 410): the caller deletes that row.
 * Exactly one outside call per push.
 */
export async function deliverPush(
  target: PushTarget,
  message: PushMessage,
  keys: VapidKeys,
  fetcher: typeof fetch = fetch,
): Promise<PushResult> {
  const body = await encryptPayload(target, JSON.stringify(message));
  const res = await fetcher(target.endpoint, {
    method: "POST",
    headers: {
      Authorization: await cachedAuthorization(target.endpoint, keys),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "normal",
    },
    body,
  });
  return { ok: res.ok, gone: res.status === 404 || res.status === 410, status: res.status };
}
