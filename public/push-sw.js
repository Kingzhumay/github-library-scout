/* Step 7.1 — web push inside the app's service worker (imported by sw.js via Workbox
   importScripts). Shows the notification; a tap opens or focuses the app.
   Unread badge (31 Dec 2026): every push (except the own test push) adds +1 to the number
   on the app icon. The app writes the real unread count to the same cache entry whenever it
   is open (src/lib/app-badge.ts), so the count starts from what the user has not seen. */
const BADGE_CACHE = "lp-badge";
const BADGE_KEY = "/__lp-badge-count";
const NO_BADGE_TAGS = ["lp-test"];

async function bumpBadge() {
  if (!self.navigator || typeof self.navigator.setAppBadge !== "function") return;
  try {
    const cache = await caches.open(BADGE_CACHE);
    const old = await cache.match(BADGE_KEY);
    const n = Math.min(999, (parseInt(old ? await old.text() : "0", 10) || 0) + 1);
    await cache.put(
      BADGE_KEY,
      new Response(String(n), { headers: { "content-type": "text/plain" } }),
    );
    await self.navigator.setAppBadge(n);
  } catch (e) {
    // badge is a bonus; the notification itself must always show
  }
}

self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch (e) {
    d = { body: event.data ? event.data.text() : "" };
  }
  const url = typeof d.url === "string" && d.url.startsWith("/") ? d.url : "/";
  const countIt = NO_BADGE_TAGS.indexOf(d.tag) === -1;
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(d.title || "LibraryPro", {
        body: d.body || "",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: d.tag || undefined,
        data: { url },
      }),
      countIt ? bumpBadge() : Promise.resolve(),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).origin === self.location.origin && "focus" in c) {
          return c.focus().then((w) => (url !== "/" && w && "navigate" in w ? w.navigate(url) : w));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
