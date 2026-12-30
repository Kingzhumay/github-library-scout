// The only place the offline service worker is registered. It never runs in
// development, inside an iframe, or on Lovable preview hosts, where a cached
// worker would keep serving stale pages.
const SW_PATH = "/sw.js";
// Fallback: if the built offline worker (/sw.js) is missing on the live host, register the
// push-only worker from public/ so notifications still work (no offline cache then).
const PUSH_SW_PATH = "/push-sw.js";
const PREVIEW_SUFFIXES = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"];
const PREVIEW_LABEL = /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/;
const DEV_LABEL = /^project--.+-dev$/;

function isPreviewHost(host: string): boolean {
  const label = host.split(".")[0] ?? "";
  if (PREVIEW_SUFFIXES.some((s) => host.endsWith(s))) {
    if (PREVIEW_LABEL.test(label) || DEV_LABEL.test(label)) return true;
  }
  return ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"].some(
    (d) => host === d || host.endsWith(`.${d}`),
  );
}

function inIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

async function unregisterAppWorkers(): Promise<void> {
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(
    regs
      .filter((r) => {
        const url = r.active?.scriptURL ?? r.waiting?.scriptURL ?? r.installing?.scriptURL ?? "";
        const path = url === "" ? "" : new URL(url).pathname;
        return path === SW_PATH || path === PUSH_SW_PATH;
      })
      .map((r) => r.unregister()),
  );
}

export async function registerServiceWorker(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const host = window.location.hostname.toLowerCase();
  const refused =
    !import.meta.env.PROD ||
    inIframe() ||
    isPreviewHost(host) ||
    new URLSearchParams(window.location.search).get("sw") === "off";

  try {
    if (refused) {
      await unregisterAppWorkers();
      return;
    }
    let registration: ServiceWorkerRegistration;
    try {
      registration = await navigator.serviceWorker.register(SW_PATH);
    } catch {
      // /sw.js not deployed (404) — keep push working with the push-only worker.
      await navigator.serviceWorker.register(PUSH_SW_PATH);
      return;
    }
    try {
      const cache = await caches.open(`workbox-runtime-${registration.scope}`);
      const path = window.location.pathname;
      if (!(await cache.match(path))) await cache.add(path);
    } catch {
      // the page is cached on a later visit instead
    }
  } catch {
    // the app works without offline support
  }
}
