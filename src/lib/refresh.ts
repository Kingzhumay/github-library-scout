import type { QueryClient } from "@tanstack/react-query";
import { resetSharedVersions, withFreshLoads } from "@/lib/version-cache";

/**
 * Step 6.5 — one freshness rule for the whole app + Refresh / pull-to-refresh.
 *
 * - Every query counts as fresh for 5 minutes (`STALE_MS`, QueryClient default). Reopening a
 *   screen inside that time makes no server call. Exceptions are listed in NEXT_PROMPT.md.
 * - Refresh button / pull-down always loads at once, ignoring the 5 minutes: what is on
 *   screen loads now; every other page is marked old and loads fresh when next opened.
 *   Screens that are not open never fetch in the background.
 * - Versioned lists (Step 6.2/6.3) first make a NEW version call (the 3 s shared call is
 *   dropped), so they download only when something really changed; otherwise phone copy.
 */
export const STALE_MS = 5 * 60 * 1000;

/** Finger must pull this far (after resistance) to trigger a refresh. */
export const PULL_TRIGGER_PX = 64;
/** The pull indicator never moves further than this. */
export const PULL_MAX_PX = 96;
/** Finger movement is halved, so a light swipe never refreshes by mistake. */
export const PULL_RESISTANCE = 0.5;

/** Finger moved `dy` px down → how far the indicator shows (0 … PULL_MAX_PX). */
export function pullOffset(dy: number): number {
  if (!Number.isFinite(dy) || dy <= 0) return 0;
  return Math.min(PULL_MAX_PX, Math.round(dy * PULL_RESISTANCE));
}

/** Release now = refresh? */
export function pullReady(dy: number): boolean {
  return pullOffset(dy) >= PULL_TRIGGER_PX;
}

/**
 * Should this touch start a pull? Only at the very top of the page, one finger, no dialog /
 * sheet / menu open (they scroll on their own), and not inside a box that is scrolled down.
 */
export function canStartPull(opts: {
  scrollY: number;
  touches: number;
  overlayOpen: boolean;
  insideScrolledBox: boolean;
}): boolean {
  return opts.scrollY <= 0 && opts.touches === 1 && !opts.overlayOpen && !opts.insideScrolledBox;
}

/** First finger move decides: mostly sideways (tables, chips) = not a pull. */
export function isVerticalPull(dx: number, dy: number): boolean {
  return dy > 0 && Math.abs(dy) > Math.abs(dx);
}

/**
 * 30 Dec (6.6b): a Refresh that waits this long is called failed, so the spinner always
 * stops and the owner gets "Try again" (a weak network can keep a request open for minutes).
 */
export const REFRESH_TIMEOUT_MS = 20_000;

let running: Promise<boolean> | null = null;

/**
 * Load what is on screen again now. Returns true when everything loaded, false when at least
 * one list on screen failed (caller shows an error + retry). Taps while running share it.
 */
export function refreshNow(
  queryClient: QueryClient,
  timeoutMs: number = REFRESH_TIMEOUT_MS,
): Promise<boolean> {
  if (running) return running;
  running = (async () => {
    try {
      resetSharedVersions();
      // 30 Dec owner ask: one tap refreshes every page. All lists are marked old, but only
      // what is on screen loads now (straight from the server, no phone copy); other pages
      // load the next time they open.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
      });
      const done = await Promise.race([
        withFreshLoads(() => queryClient.invalidateQueries(undefined, { cancelRefetch: false })),
        timedOut,
      ]).finally(() => clearTimeout(timer));
      if (done === "timeout") return false;
      return !queryClient
        .getQueryCache()
        .findAll({ type: "active" })
        .some((q) => q.state.status === "error");
    } catch {
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}
