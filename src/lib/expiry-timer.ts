import { useSyncExternalStore } from "react";
import { addDays, todayIST } from "@/lib/admin-data";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const IST_OFFSET = 330 * 60 * 1000;

export type ExpiryTone = "ok" | "soon" | "expired";
export type ExpiryLeft =
  | { unit: "days" | "hours" | "minutes"; count: number; tone: ExpiryTone }
  | { unit: "expired"; count: 0; tone: "expired" };

/** A plan is usable until the end of its expiry day in IST (same as public.org_writable()). */
export function expiryEndMs(expiry: string): number {
  const [y = 0, m = 1, d = 1] = expiry.split("-").map(Number);
  return Date.UTC(y, m - 1, d + 1) - IST_OFFSET;
}

/** Same date rule as public.org_writable(): usable through the end of the expiry day (IST). */
export function planActive(expiry: string | null, today: string): boolean {
  return !!expiry && expiry >= today;
}

/**
 * Time left on a library subscription, for the small clock label.
 * Amber uses the same 7-day rule as the plan banner; past the expiry day it is red.
 */
export function expiryLeft(expiry: string | null, nowMs: number, soonDays = 7): ExpiryLeft {
  if (!expiry) return { unit: "expired", count: 0, tone: "expired" };
  const left = expiryEndMs(expiry) - nowMs;
  if (left <= 0) return { unit: "expired", count: 0, tone: "expired" };
  const today = todayIST(new Date(nowMs));
  const tone: ExpiryTone = expiry <= addDays(today, soonDays) ? "soon" : "ok";
  if (left >= DAY) return { unit: "days", count: Math.floor(left / DAY), tone };
  if (left >= HOUR) return { unit: "hours", count: Math.floor(left / HOUR), tone };
  return { unit: "minutes", count: Math.max(1, Math.ceil(left / 60000)), tone };
}

// One shared minute ticker for every timer on the screen (no polling, no network).
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 60 * 1000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Current time, refreshed once a minute. */
export function useNowMinute(): number {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  );
}

/** Today's IST date; changes at IST midnight so an open app locks itself when the plan ends. */
export function useTodayIST(): string {
  return todayIST(new Date(useNowMinute()));
}
