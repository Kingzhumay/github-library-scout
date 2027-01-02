import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SeatMapResponse } from "@/lib/seat-map.functions";
import { seatCounts, seatFreeFor } from "@/lib/seat-map-helpers";
import {
  seatMapErrorCode,
  shiftTabs,
  shortTime,
  timeIST,
  type SeatMapError,
} from "@/lib/seat-map-view";

type Props = {
  branchId: string;
  /** Worker call (`getPublicSeatMap`); passed in so the page and the Seat tab share this view. */
  load: (branchId: string) => Promise<SeatMapResponse>;
  /** Public page: show library + branch name on top (the student shell header already has it). */
  showNames?: boolean;
};

/**
 * Step 9.1b — free / occupied seats of one branch for today, per shift, no names.
 * One Worker call on open and one per Refresh tap (no polling); the Worker answers from the
 * 60 s Cloudflare cache, so Supabase sees at most ~1 read / minute / library.
 */
export function PublicSeatMapView({ branchId, load, showNames = false }: Props) {
  const { t, i18n } = useTranslation();
  const [res, setRes] = useState<SeatMapResponse | null>(null);
  const [error, setError] = useState<SeatMapError | null>(null);
  const [busy, setBusy] = useState(true);
  const [tabKey, setTabKey] = useState<string | null>(null);

  const fetchMap = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      setRes(await load(branchId));
    } catch (err) {
      setError(seatMapErrorCode(err));
    } finally {
      setBusy(false);
    }
  }, [branchId, load]);

  useEffect(() => {
    void fetchMap();
  }, [fetchMap]);

  const map = res?.map ?? null;
  const tabs = map?.open ? shiftTabs(map.shifts) : [];
  const tab = tabs.find((x) => x.key === tabKey) ?? tabs[tabs.length - 1] ?? null;
  const counts = map?.open && tab ? seatCounts(map.seats, tab.mask) : null;

  const refreshBtn = (
    <button
      type="button"
      disabled={busy}
      onClick={() => void fetchMap()}
      className="bg-muted flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium disabled:opacity-60"
    >
      {busy ? (
        <Loader2 className="size-4 animate-spin" aria-hidden />
      ) : (
        <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden />
      )}
      <span>{error ? t("x91b.retry") : t("x91b.refresh")}</span>
    </button>
  );

  return (
    <section className="grid gap-3" aria-label={t("x91b.title")} aria-busy={busy}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {showNames && map ? (
            <>
              <h1 className="truncate text-xl font-bold tracking-tight" data-testid="map-library">
                {map.library}
              </h1>
              <p className="text-muted-foreground truncate text-sm" data-testid="map-branch">
                {map.branch}
              </p>
            </>
          ) : (
            <h2 className="text-lg font-bold tracking-tight">{t("x91b.title")}</h2>
          )}
          {res && (
            <p className="text-muted-foreground text-xs">
              {t("x91b.updated", { time: timeIST(res.builtAt, i18n.language) })}
            </p>
          )}
        </div>
        {refreshBtn}
      </div>

      {error && (
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 flex gap-3 rounded-lg border px-4 py-3"
        >
          <AlertTriangle
            className="text-destructive mt-0.5 size-5 shrink-0"
            strokeWidth={1.75}
            aria-hidden
          />
          <p className="text-sm font-medium">{t(`x91b.err.${error}`)}</p>
        </div>
      )}

      {!map && busy && !error && (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {t("x91b.loading")}
        </p>
      )}

      {map && !map.open && (
        <div role="status" className="bg-muted grid gap-1 rounded-lg px-4 py-3">
          <p className="font-semibold">{t(`x91b.closed.${map.closed}`)}</p>
          <p className="text-muted-foreground text-sm">{t("x91b.closed.body")}</p>
        </div>
      )}

      {map?.open && tab && (
        <>
          {tabs.length > 1 && (
            <div
              role="tablist"
              aria-label={t("x91b.shifts")}
              className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
            >
              {tabs.map((x) => {
                const active = x.key === tab.key;
                return (
                  <button
                    key={x.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTabKey(x.key)}
                    className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium ${
                      active ? "bg-primary text-primary-foreground" : "bg-muted"
                    }`}
                  >
                    {x.shift ? (
                      <>
                        {x.shift.name}
                        {x.shift.start && x.shift.end ? (
                          <span className="ml-1 text-xs opacity-80">
                            {shortTime(x.shift.start)}–{shortTime(x.shift.end)}
                          </span>
                        ) : null}
                      </>
                    ) : x.key === "full" ? (
                      t("x91b.fullDay")
                    ) : (
                      t("x91b.allSeats")
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {map.seats.length === 0 ? (
            <p className="bg-muted rounded-lg px-4 py-3 text-sm">{t("x91b.noSeats")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="flex items-center gap-1.5" data-testid="map-free">
                  <span className="size-3 rounded-sm bg-emerald-500" aria-hidden />
                  {t("x91b.freeCount", { count: counts?.free ?? 0 })}
                </span>
                <span className="flex items-center gap-1.5" data-testid="map-taken">
                  <span className="bg-muted-foreground/40 size-3 rounded-sm" aria-hidden />
                  {t("x91b.takenCount", { count: counts?.taken ?? 0 })}
                </span>
              </div>
              <ul className="grid grid-cols-5 gap-2 sm:grid-cols-6" aria-label={t("x91b.seats")}>
                {map.seats.map((s) => {
                  const free = seatFreeFor(s, tab.mask);
                  return (
                    <li
                      key={s.id}
                      aria-label={t(free ? "x91b.seatFree" : "x91b.seatTaken", { no: s.no })}
                      data-free={free ? "1" : "0"}
                      className={`flex aspect-square items-center justify-center rounded-lg border text-sm font-semibold ${
                        free
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
                          : "bg-muted text-muted-foreground border-transparent line-through"
                      }`}
                    >
                      {s.no}
                    </li>
                  );
                })}
              </ul>
              <p className="text-muted-foreground text-xs">{t("x91b.hint")}</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
