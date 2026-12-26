import { useCallback, useEffect, useState } from "react";
import { todayIST } from "@/lib/admin-data";

/**
 * Who got a message of this type today, kept on this device.
 * WhatsApp gives no "sent" signal back, so opening the chat counts as sent.
 */
export function useSentToday(scope: string) {
  const key = scope ? `lp:sent:${scope}:${todayIST()}` : "";
  const [sent, setSent] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!key) return;
    try {
      const raw = window.localStorage.getItem(key);
      setSent(new Set(raw ? (JSON.parse(raw) as string[]) : []));
    } catch {
      setSent(new Set());
    }
  }, [key]);

  const mark = useCallback(
    (id: string) => {
      setSent((prev) => {
        const next = new Set(prev).add(id);
        try {
          if (key) window.localStorage.setItem(key, JSON.stringify([...next]));
        } catch {
          /* private mode: memory only */
        }
        return next;
      });
    },
    [key],
  );

  const clear = useCallback(() => {
    setSent(new Set());
    try {
      if (key) window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }, [key]);

  return { sent, mark, clear };
}
