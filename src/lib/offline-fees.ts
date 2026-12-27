import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getSupabase } from "@/lib/supabase";

/**
 * 27 Dec: offline fee entry. When the net is off, a fee entry is kept on this phone
 * (localStorage) and sent as soon as the net is back. Each entry carries its own
 * payment id, so a retry after a half-finished send can never save it twice.
 */
export type PaymentInsert = {
  id: string;
  branch_id: string;
  student_id: string;
  booking_id: string | null;
  amount: number;
  mode: string;
  paid_on: string;
  period_from: string | null;
  period_to: string | null;
};
export type OutboxItem = { row: PaymentInsert; student: string; savedAt: string; failed?: string };

const KEY = "lp-fee-outbox-v1";
const listeners = new Set<() => void>();
let cache: OutboxItem[] | null = null;

export function readOutbox(): OutboxItem[] {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "[]") as OutboxItem[];
  } catch {
    cache = [];
  }
  return cache;
}
function write(items: OutboxItem[]) {
  cache = items;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    /* storage full / private mode: keep in memory for this session */
  }
  listeners.forEach((l) => l());
}
export function queueFee(row: PaymentInsert, student: string) {
  write([...readOutbox(), { row, student, savedAt: new Date().toISOString() }]);
}
export function dropFee(id: string) {
  write(readOutbox().filter((i) => i.row.id !== id));
}

/** No connection, or the request died on the way (not a server "no"). */
export function isNetworkError(
  err: { message?: string; code?: string } | null | undefined,
): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (!err) return false;
  return !err.code && /fetch|network|load failed|timed? ?out/i.test(err.message ?? "");
}

export function newPaymentId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ ((Math.random() * 16) >> (Number(c) / 4))).toString(16),
      );
}

export function useOutbox(branchId?: string): OutboxItem[] {
  const all = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readOutbox,
    () => [] as OutboxItem[],
  );
  return branchId ? all.filter((i) => i.row.branch_id === branchId) : all;
}

/** Sends queued fees. Duplicate id = already saved earlier → drop it. */
export async function flushOutbox(): Promise<{ sent: number; failed: number }> {
  const supabase = getSupabase();
  const items = readOutbox();
  if (!supabase || !items.length || navigator.onLine === false) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  for (const it of items) {
    const { error } = await supabase.from("payments").insert(it.row);
    if (!error || error.code === "23505") {
      dropFee(it.row.id);
      sent++;
    } else if (isNetworkError(error)) {
      break; // net dropped again; try later
    } else {
      failed++;
      write(
        readOutbox().map((x) =>
          x.row.id === it.row.id ? { ...x, failed: error.code || error.message } : x,
        ),
      );
    }
  }
  return { sent, failed };
}

/** Mounted once in the owner shell: sync on start, when the net returns, and every minute. */
export function useOutboxSync() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const running = useRef(false);
  const pending = useOutbox().filter((i) => !i.failed).length;
  useEffect(() => {
    const run = async () => {
      if (running.current || !readOutbox().some((i) => !i.failed)) return;
      running.current = true;
      try {
        const r = await flushOutbox();
        if (r.sent) {
          toast.success(t("sa27.offline.synced", { count: r.sent }));
          await Promise.all(
            ["payments", "home", "dues", "analytics", "bookings"].map((k) =>
              qc.invalidateQueries({ queryKey: [k] }),
            ),
          );
        }
        if (r.failed) toast.error(t("sa27.offline.failed", { count: r.failed }));
      } finally {
        running.current = false;
      }
    };
    void run();
    window.addEventListener("online", run);
    const id = pending ? window.setInterval(run, 60_000) : undefined;
    return () => {
      window.removeEventListener("online", run);
      if (id) window.clearInterval(id);
    };
  }, [pending, qc, t]);
}

/* ---- offline student list for the fee picker (filled whenever the picker loads online) ---- */
type Lite = { id: string; name: string; phone: string | null };
const rosterKey = (b: string) => `lp-roster-${b}`;
export function rememberStudents(branchId: string, rows: Lite[]) {
  if (!rows.length) return;
  try {
    const m = new Map<string, Lite>(
      (JSON.parse(localStorage.getItem(rosterKey(branchId)) ?? "[]") as Lite[]).map((s) => [
        s.id,
        s,
      ]),
    );
    for (const s of rows) m.set(s.id, { id: s.id, name: s.name, phone: s.phone });
    localStorage.setItem(rosterKey(branchId), JSON.stringify([...m.values()].slice(-3000)));
  } catch {
    /* ignore */
  }
}
export function offlineStudents(branchId: string, search: string): Lite[] {
  try {
    const q = search.trim().toLowerCase();
    return (JSON.parse(localStorage.getItem(rosterKey(branchId)) ?? "[]") as Lite[])
      .filter((s) => !q || s.name.toLowerCase().includes(q) || (s.phone ?? "").includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 20);
  } catch {
    return [];
  }
}
