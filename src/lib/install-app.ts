import { useEffect, useState } from "react";

// Chrome/Edge/Android fire `beforeinstallprompt` once per page load when the
// app can be installed. We keep the event so a button can show the real
// "Install app" prompt later. iPhone Safari never fires it: there the user
// adds the app from the Share menu, so we show steps instead.
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

let deferred: InstallPromptEvent | null = null;
let installedNow = false;
const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((fn) => fn());
let listening = false;

export function listenForInstallPrompt(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    notify();
  });
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type InstallPlatform = "ios" | "android" | "desktop";

export function detectPlatform(ua: string): InstallPlatform {
  if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && /mobile/i.test(ua))) return "ios";
  if (/android/i.test(ua)) return "android";
  return "desktop";
}

export function useInstallApp() {
  const [, force] = useState(0);
  const [standalone, setStandalone] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>("desktop");
  useEffect(() => {
    listenForInstallPrompt();
    setStandalone(isStandalone());
    setPlatform(detectPlatform(navigator.userAgent));
    const fn = () => force((n) => n + 1);
    subscribers.add(fn);
    return () => {
      subscribers.delete(fn);
    };
  }, []);

  return {
    /** Already opened as the installed app (or just installed). */
    installed: standalone || installedNow,
    /** The browser's own install prompt is ready. */
    canPrompt: deferred !== null,
    platform,
    /** Shows the browser prompt. Returns true when the user accepted. */
    async prompt(): Promise<boolean> {
      const ev = deferred;
      if (!ev) return false;
      deferred = null;
      notify();
      await ev.prompt();
      const choice = await ev.userChoice;
      return choice.outcome === "accepted";
    },
  };
}
