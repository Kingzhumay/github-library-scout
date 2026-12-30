import { getSupabase } from "@/lib/supabase";
import { b64urlDecode, b64urlEncode } from "@/lib/web-push";

/**
 * Step 7.1 — the phone side of web push. Nothing here touches the network until the user
 * taps a button (status comes from the browser itself). Push needs the app's service
 * worker, so it works on the published app, not in the Lovable preview.
 */
export type PushSupport = "ok" | "unsupported" | "ios-install" | "no-worker";
export type PushOnResult = "on" | "denied" | "not-set-up" | "db-missing" | "failed";

const DEVICE_KEY = "lp.device";

export function isIos(ua: string, maxTouch: number): boolean {
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouch > 1);
}

/** This phone/browser's random id (kept after logout, it is not personal). */
export function deviceId(storage: Pick<Storage, "getItem" | "setItem"> = localStorage): string {
  const have = storage.getItem(DEVICE_KEY);
  if (have && /^[A-Za-z0-9_-]{8,64}$/.test(have)) return have;
  const id = b64urlEncode(crypto.getRandomValues(new Uint8Array(16)));
  storage.setItem(DEVICE_KEY, id);
  return id;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  try {
    return (await navigator.serviceWorker.getRegistration("/")) ?? null;
  } catch {
    return null;
  }
}

export async function pushSupport(): Promise<PushSupport> {
  if (typeof window === "undefined") return "unsupported";
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  const ios = isIos(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return ios && !standalone ? "ios-install" : "unsupported";
  }
  if (ios && !standalone) return "ios-install";
  return (await registration()) ? "ok" : "no-worker";
}

/** Is this phone already getting notifications (browser state only, no network)? */
export async function pushIsOn(): Promise<boolean> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return false;
  const reg = await registration();
  return Boolean(await reg?.pushManager.getSubscription());
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const have = sub.options?.applicationServerKey;
  if (!have) return false;
  return b64urlEncode(new Uint8Array(have)) === b64urlEncode(key);
}

export async function turnPushOn(
  getPublicKey: () => Promise<string | null>,
): Promise<PushOnResult> {
  const reg = await registration();
  if (!reg) return "failed";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  const publicKey = await getPublicKey();
  if (!publicKey) return "not-set-up";
  const key = b64urlDecode(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe(); // keys were changed by the Super Admin
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const json = sub.toJSON();
  const db = getSupabase();
  if (!db || !json.endpoint || !json.keys?.["p256dh"] || !json.keys["auth"]) return "failed";
  const { error } = await db.rpc("lp_save_push_subscription", {
    p_device: deviceId(),
    p_endpoint: json.endpoint,
    p_p256dh: json.keys["p256dh"],
    p_auth: json.keys["auth"],
  });
  if (error) return error.code === "PGRST202" || error.code === "42883" ? "db-missing" : "failed";
  return "on";
}

export async function turnPushOff(): Promise<void> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  await sub?.unsubscribe();
  await getSupabase()?.from("push_subscriptions").delete().eq("device_id", deviceId());
}

/**
 * Logout: the next person on this phone must not get this login's notifications.
 * No network at all when push was never turned on here; never waits more than 2 s.
 */
export async function forgetPushOnLogout(): Promise<void> {
  try {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const reg = await registration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await Promise.race([turnPushOff(), new Promise((resolve) => setTimeout(resolve, 2000))]);
  } catch {
    // logout always continues
  }
}
