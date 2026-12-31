import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import {
  BADGE_CACHE,
  BADGE_KEY,
  NO_BADGE_TAGS,
  badgeCount,
  canBadge,
  clearIconBadge,
  setIconBadge,
} from "@/lib/app-badge";

function fakeCaches() {
  const store = new Map<string, string>();
  const cache = {
    put: vi.fn(async (k: string, r: Response) => void store.set(k, await r.text())),
    match: vi.fn(async (k: string) => (store.has(k) ? new Response(store.get(k)) : undefined)),
  };
  return { store, api: { open: vi.fn(async () => cache) } };
}

describe("app icon badge", () => {
  const nav = navigator as unknown as Record<string, unknown>;
  let c: ReturnType<typeof fakeCaches>;
  beforeEach(() => {
    c = fakeCaches();
    vi.stubGlobal("caches", c.api);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete nav["setAppBadge"];
    delete nav["clearAppBadge"];
  });

  it("cleans the number", () => {
    expect(badgeCount(3)).toBe(3);
    expect(badgeCount(2.7)).toBe(2);
    expect(badgeCount(-1)).toBe(0);
    expect(badgeCount(NaN)).toBe(0);
    expect(badgeCount("4")).toBe(4);
    expect(badgeCount(5000)).toBe(999);
  });

  it("shows the unread count and saves it for the service worker", async () => {
    const set = vi.fn(async () => {});
    nav["setAppBadge"] = set;
    nav["clearAppBadge"] = vi.fn(async () => {});
    expect(canBadge()).toBe(true);
    await setIconBadge(1);
    expect(set).toHaveBeenCalledWith(1);
    expect(c.api.open).toHaveBeenCalledWith(BADGE_CACHE);
    expect(c.store.get(BADGE_KEY)).toBe("1");
  });

  it("0 clears the icon (and logout clears it)", async () => {
    const clear = vi.fn(async () => {});
    nav["setAppBadge"] = vi.fn(async () => {});
    nav["clearAppBadge"] = clear;
    await setIconBadge(0);
    await clearIconBadge();
    expect(clear).toHaveBeenCalledTimes(2);
    expect(c.store.get(BADGE_KEY)).toBe("0");
  });

  it("never throws on phones without the API (Android Chrome) or blocked storage", async () => {
    expect(canBadge()).toBe(false);
    vi.stubGlobal("caches", { open: vi.fn(async () => Promise.reject(new Error("blocked"))) });
    await expect(setIconBadge(2)).resolves.toBeUndefined();
    nav["setAppBadge"] = vi.fn(async () => Promise.reject(new Error("not installed")));
    await expect(setIconBadge(2)).resolves.toBeUndefined();
  });

  it("service worker uses the same cache names and skips the test push", () => {
    const sw = readFileSync("public/push-sw.js", "utf8");
    expect(sw).toContain(`"${BADGE_CACHE}"`);
    expect(sw).toContain(`"${BADGE_KEY}"`);
    for (const tag of NO_BADGE_TAGS) expect(sw).toContain(`"${tag}"`);
    expect(sw).toContain("setAppBadge");
  });

  it("service worker push adds +1 from the saved count", async () => {
    const sw = readFileSync("public/push-sw.js", "utf8");
    const handlers: Record<string, (e: unknown) => void> = {};
    const setAppBadge = vi.fn(async () => {});
    const shown: unknown[] = [];
    const self = {
      navigator: { setAppBadge },
      registration: { showNotification: vi.fn(async (...a: unknown[]) => void shown.push(a)) },
      addEventListener: (n: string, f: (e: unknown) => void) => (handlers[n] = f),
      clients: {},
      location: { origin: "https://x" },
    };
    c.store.set(BADGE_KEY, "2");
    new Function("self", "caches", sw)(self, c.api);
    const run = async (data: object) => {
      let p: Promise<unknown> = Promise.resolve();
      handlers["push"]!({
        data: { json: () => data },
        waitUntil: (x: Promise<unknown>) => (p = x),
      });
      await p;
    };
    await run({ title: "Suchna", body: "Kal band", tag: "lp-ann-1" });
    expect(setAppBadge).toHaveBeenLastCalledWith(3);
    expect(c.store.get(BADGE_KEY)).toBe("3");
    await run({ title: "Test", tag: "lp-test" });
    expect(setAppBadge).toHaveBeenCalledTimes(1);
    expect(shown).toHaveLength(2);
  });
});
