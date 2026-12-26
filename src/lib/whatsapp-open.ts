/**
 * Opening WhatsApp reliably. A plain <a href="https://wa.me/..." target="_blank"> often does
 * nothing in the installed app (PWA) on phones, and the "next reminder" button changes its
 * link the moment it is tapped. So every wa.me link is caught on tap (capture phase, before
 * React re-renders) and opened here: on phones straight in the WhatsApp app, with the web
 * link as a fallback when the app doesn't open; on computers in a new tab.
 */

export type WaTarget = { phone: string; text: string };

/** wa.me / api.whatsapp.com link → number + message, or null for any other link. */
export function parseWaLink(href: string): WaTarget | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  if (host === "wa.me") {
    return { phone: u.pathname.replace(/\D/g, ""), text: u.searchParams.get("text") ?? "" };
  }
  if (host === "api.whatsapp.com" && u.pathname.startsWith("/send")) {
    return {
      phone: (u.searchParams.get("phone") ?? "").replace(/\D/g, ""),
      text: u.searchParams.get("text") ?? "",
    };
  }
  return null;
}

function query({ phone, text }: WaTarget): string {
  const q = new URLSearchParams();
  if (phone) q.set("phone", phone);
  if (text) q.set("text", text);
  return q.toString();
}

/** whatsapp://send?... — opens the app directly on phones. */
export function waAppUrl(target: WaTarget): string {
  return `whatsapp://send?${query(target)}`;
}

/** https://api.whatsapp.com/send?... — works everywhere, slower on phones. */
export function waWebUrl(target: WaTarget): string {
  return `https://api.whatsapp.com/send?${query(target)}`;
}

function isPhone(): boolean {
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function openWhatsApp(target: WaTarget): void {
  const web = waWebUrl(target);
  if (!isPhone()) {
    const w = window.open(web, "_blank");
    if (w) w.opener = null;
    else window.location.href = web;
    return;
  }
  // App first; if the page is still in front after a moment, WhatsApp didn't open → web link.
  let left = false;
  const onHide = () => {
    if (document.visibilityState === "hidden") left = true;
  };
  document.addEventListener("visibilitychange", onHide);
  window.setTimeout(() => {
    document.removeEventListener("visibilitychange", onHide);
    if (!left && document.visibilityState === "visible") window.location.href = web;
  }, 1600);
  window.location.href = waAppUrl(target);
}

/** Catch taps on every WhatsApp link in the app. Returns the undo function. */
export function installWhatsAppLinks(): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (!a) return;
    const target = parseWaLink((a as HTMLAnchorElement).href);
    if (!target) return;
    e.preventDefault();
    openWhatsApp(target);
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
