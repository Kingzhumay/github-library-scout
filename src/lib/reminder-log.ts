import { useCallback, useEffect, useState } from "react";
import { todayIST } from "@/lib/admin-data";

/**
 * Which bookings got a WhatsApp reminder today, kept on this device.
 * WhatsApp gives no "sent" signal back, so tapping the reminder counts as sent.
 */
export function useRemindedToday(branchId: string | undefined) {
  const key = branchId ? `lp:reminded:${branchId}:${todayIST()}` : "";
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
    (bookingId: string) => {
      setSent((prev) => {
        const next = new Set(prev).add(bookingId);
        try {
          if (key) window.localStorage.setItem(key, JSON.stringify([...next]));
        } catch {
          /* private mode: keep it in memory only */
        }
        return next;
      });
    },
    [key],
  );

  return { sent, mark };
}
