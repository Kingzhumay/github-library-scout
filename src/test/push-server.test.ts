import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendTestPushFor } from "@/lib/push.functions";
import { deviceId, isIos } from "@/lib/push-client";
import { b64urlEncode, generateVapidKeys } from "@/lib/web-push";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

async function phoneRow() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  return {
    id: "row-1",
    endpoint: "https://fcm.googleapis.com/fcm/send/xyz",
    p256dh: b64urlEncode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    auth: b64urlEncode(crypto.getRandomValues(new Uint8Array(16))),
  };
}

function fakeDb(row: unknown, error: unknown = null) {
  const calls: string[] = [];
  const chain: Record<string, unknown> = {};
  chain["select"] = (cols: string) => (calls.push(`select ${cols}`), chain);
  chain["eq"] = (c: string, v: string) => (calls.push(`eq ${c}=${v}`), chain);
  chain["maybeSingle"] = () => Promise.resolve({ data: row, error });
  chain["delete"] = () => (calls.push("delete"), chain);
  chain["then"] = (ok: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(ok);
  const db = { from: (t: string) => (calls.push(`from ${t}`), chain) };
  return { db: db as unknown as SupabaseClient, calls };
}

const msg = { title: "LibraryPro test", body: "ok" };

describe("test push (Worker)", () => {
  it("reads only my row for this phone and sends one push", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const { db, calls } = fakeDb(await phoneRow());
    const fetcher = vi.fn(async () => new Response(null, { status: 201 }));
    const r = await sendTestPushFor({
      db,
      uid: "u1",
      deviceId: "dev-12345",
      message: msg,
      keys,
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(r).toEqual({ sent: 1, gone: 0, status: 201 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      "from push_subscriptions",
      "select id,endpoint,p256dh,auth",
      "eq user_id=u1",
      "eq device_id=dev-12345",
    ]);
  });

  it("phone unsubscribed (410) → row deleted", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const { db, calls } = fakeDb(await phoneRow());
    const fetcher = vi.fn(async () => new Response(null, { status: 410 }));
    const r = await sendTestPushFor({
      db,
      uid: "u1",
      deviceId: "dev-12345",
      message: msg,
      keys,
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(r).toEqual({ sent: 0, gone: 1, status: 410 });
    expect(calls).toContain("delete");
    expect(calls.at(-1)).toBe("eq id=row-1");
  });

  it("no row, missing table, bad token", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "mailto:a@b.c" };
    const go = (row: unknown, err: unknown) =>
      sendTestPushFor({
        db: fakeDb(row, err).db,
        uid: "u1",
        deviceId: "dev-12345",
        message: msg,
        keys,
      });
    await expect(go(null, null)).rejects.toThrow("LP_NO_SUBSCRIPTION");
    await expect(go(null, { code: "42P01" })).rejects.toThrow("LP_PUSH_DB_MISSING");
    await expect(go(null, { code: "PGRST301" })).rejects.toThrow("LP_UNAUTHORIZED");
  });
});

describe("push on the phone", () => {
  it("device id is made once and kept", () => {
    const store = new Map<string, string>();
    const s = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const a = deviceId(s);
    expect(a).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(deviceId(s)).toBe(a);
    store.set("lp.device", "bad id!");
    expect(deviceId(s)).not.toBe("bad id!");
  });

  it("spots iPhone / iPad (new iPads say Macintosh)", () => {
    expect(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5)).toBe(true);
    expect(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(isIos("Mozilla/5.0 (Linux; Android 14)", 5)).toBe(false);
  });

  it("all push texts exist in 3 languages, iPhone note mentions iOS 16.4", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        typeof v === "object" ? keys(v as object, `${p}${k}.`) : [`${p}${k}`],
      );
    expect(keys(hi.push)).toEqual(keys(en.push));
    expect(keys(hinglish.push)).toEqual(keys(en.push));
    for (const l of [en, hi, hinglish]) expect(l.push.iphoneHelp).toContain("16.4");
  });
});
