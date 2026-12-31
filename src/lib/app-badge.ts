// Unread badge on the app icon (owner idea, 31 Dec 2026).
// The number lives on the phone only: no server call, no new table. The app writes the
// real unread count here every time it knows it; the service worker (public/push-sw.js)
// adds +1 for every push that arrives while the app is closed, starting from this number.
// Works where the browser has the Badging API (iPhone Home Screen app iOS 16.4+, Chrome /
// Edge installed app on Windows / Mac). Android Chrome has no API: there Android itself
// shows the dot / number while the notification is in the tray.

/** Shared with public/push-sw.js — keep both names the same. */
export const BADGE_CACHE = "lp-badge";
export const BADGE_KEY = "/__lp-badge-count";

/** Pushes that must not raise the icon number (the user's own test push). */
export const NO_BADGE_TAGS = ["lp-test"];

/** A safe whole number 0..999 from anything. */
export function badgeCount(n: unknown): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(999, Math.floor(v));
}

type BadgeNavigator = Navigator & {
  setAppBadge?: (n?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** True when this browser can show a number on the app icon. */
export function canBadge(): boolean {
  return typeof navigator !== "undefined" && "setAppBadge" in navigator;
}

async function saveCount(n: number): Promise<void> {
  if (typeof caches === "undefined") return;
  const cache = await caches.open(BADGE_CACHE);
  await cache.put(
    BADGE_KEY,
    new Response(String(n), { headers: { "content-type": "text/plain" } }),
  );
}

/** Show `n` on the app icon (0 = no badge) and remember it for the service worker. Never throws. */
export async function setIconBadge(n: number): Promise<void> {
  const count = badgeCount(n);
  try {
    await saveCount(count);
  } catch {
    // storage blocked (private mode): the icon still updates below
  }
  const nav = (typeof navigator !== "undefined" ? navigator : undefined) as
    BadgeNavigator | undefined;
  try {
    if (!nav?.setAppBadge) return;
    if (count > 0) await nav.setAppBadge(count);
    else if (nav.clearAppBadge) await nav.clearAppBadge();
    else await nav.setAppBadge(0);
  } catch {
    // not installed / permission off: nothing to show
  }
}

/** Logout: the next login on this phone starts with a clean icon. */
export function clearIconBadge(): Promise<void> {
  return setIconBadge(0);
}
