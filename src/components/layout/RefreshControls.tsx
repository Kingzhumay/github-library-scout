import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  canStartPull,
  isVerticalPull,
  pullOffset,
  pullReady,
  PULL_TRIGGER_PX,
} from "@/lib/refresh";
import { useRefreshNow } from "@/lib/use-refresh-now";

/** Round Refresh button for the header (same look as the bell). */
export function RefreshButton({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { busy, run } = useRefreshNow();
  return (
    <button
      type="button"
      aria-label={busy ? t("refresh.refreshing") : t("refresh.button")}
      aria-busy={busy}
      disabled={busy}
      onClick={() => void run()}
      className={cn(
        "bg-card shadow-soft flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-80",
        className,
      )}
    >
      <RefreshCw className={cn("size-5", busy && "animate-spin")} strokeWidth={1.75} aria-hidden />
    </button>
  );
}

const OVERLAY = '[role="dialog"],[role="alertdialog"],[role="menu"],[data-vaul-drawer]';

function insideScrolledBox(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el.scrollTop > 0) return true;
    el = el.parentElement;
  }
  return false;
}

/**
 * Pull down at the top of any screen → refresh what is on screen. Native listeners on
 * `document`, so touches inside dialogs (React portals) never start a pull. The browser's
 * own pull-down page reload (a full app download) is switched off while the app is open.
 */
export function PullToRefresh() {
  const { t } = useTranslation();
  const { busy, run } = useRefreshNow();
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const decided = useRef<"pull" | "no" | null>(null);
  const dyRef = useRef(0);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overscrollBehaviorY;
    root.style.overscrollBehaviorY = "contain";

    const reset = () => {
      start.current = null;
      decided.current = null;
      dyRef.current = 0;
      setOffset(0);
    };
    const onStart = (e: TouchEvent) => {
      if (busyRef.current) return;
      const touch = e.touches[0];
      if (
        !touch ||
        !canStartPull({
          scrollY: window.scrollY,
          touches: e.touches.length,
          overlayOpen: !!document.querySelector(OVERLAY),
          insideScrolledBox: insideScrolledBox(e.target),
        })
      )
        return;
      start.current = { x: touch.clientX, y: touch.clientY };
      decided.current = null;
    };
    const onMove = (e: TouchEvent) => {
      const s = start.current;
      const touch = e.touches[0];
      if (!s || !touch) return;
      const dx = touch.clientX - s.x;
      const dy = touch.clientY - s.y;
      if (decided.current === null && (Math.abs(dx) > 6 || Math.abs(dy) > 6))
        decided.current = isVerticalPull(dx, dy) && window.scrollY <= 0 ? "pull" : "no";
      if (decided.current !== "pull") return;
      dyRef.current = dy;
      setOffset(pullOffset(dy));
    };
    const onEnd = () => {
      const fire = decided.current === "pull" && pullReady(dyRef.current);
      reset();
      if (fire) void runRef.current();
    };
    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", reset, { passive: true });
    return () => {
      root.style.overscrollBehaviorY = before;
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", reset);
    };
  }, []);

  const shown = busy ? PULL_TRIGGER_PX : offset;
  if (!shown) return null;
  const ready = busy || offset >= PULL_TRIGGER_PX;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-[calc(4rem+env(safe-area-inset-top))] z-40 flex justify-center"
      style={{ transform: `translateY(${Math.round(shown / 2)}px)` }}
      role="status"
      aria-live="polite"
    >
      <span className="bg-card text-foreground shadow-pill flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold">
        <RefreshCw
          className={cn("size-4", busy && "animate-spin")}
          style={busy ? undefined : { transform: `rotate(${offset * 4}deg)` }}
          strokeWidth={2}
          aria-hidden
        />
        {busy ? t("refresh.refreshing") : ready ? t("refresh.release") : t("refresh.pull")}
      </span>
    </div>
  );
}
