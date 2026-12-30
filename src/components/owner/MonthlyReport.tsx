import { useQuery } from "@tanstack/react-query";
import { Download, FileImage, Loader2, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogClass } from "@/components/owner/BranchSettingsDialog";
import { todayIST } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { buildMonthReport, lastMonth, type MonthReport } from "@/lib/library-insights";
import { getSupabase } from "@/lib/supabase";
import { versioned } from "@/lib/versioned-query";
import { isNum } from "@/lib/version-cache";

type Report = MonthReport & { profit: number; seats: number; filled: number };

/** Saved report copy must carry its numbers. */
function isMonthReport(d: unknown): d is Report {
  const r = d as Partial<Report> | null;
  return !!r && typeof r === "object" && isNum(r.profit) && isNum(r.seats) && isNum(r.filled);
}

/** On-demand only: 4 small reads for last month, cached for the session. */
function useMonthReport(branchId: string, enabled: boolean) {
  const m = lastMonth();
  return useQuery({
    queryKey: ["analytics", branchId, "month-report", m.key],
    enabled,
    staleTime: 60 * 60 * 1000,
    queryFn: (): Promise<Report> =>
      versioned({
        branchId,
        lists: ["payments", "expenses", "students", "bookings", "seats"],
        sub: `month-report:${branchId}:${m.key}`,
        isData: isMonthReport,
        fetcher: async (): Promise<Report> => {
          const supabase = getSupabase();
          if (!supabase) throw new Error("no client");
          const [p, e, j, l, s, r] = await Promise.all([
            supabase
              .from("payments")
              .select("amount, mode")
              .eq("branch_id", branchId)
              .gte("paid_on", m.start)
              .lte("paid_on", m.end)
              .limit(10000),
            supabase
              .from("expenses")
              .select("amount")
              .eq("branch_id", branchId)
              .gte("spent_on", m.start)
              .lte("spent_on", m.end)
              .limit(5000),
            supabase
              .from("students")
              .select("id", { count: "exact", head: true })
              .eq("branch_id", branchId)
              .is("deleted_at", null)
              .gte("joined_on", m.start)
              .lte("joined_on", m.end),
            supabase
              .from("bookings")
              .select("id", { count: "exact", head: true })
              .eq("branch_id", branchId)
              .eq("status", "left")
              .gte("end_date", m.start)
              .lte("end_date", m.end),
            supabase
              .from("seats")
              .select("id", { count: "exact", head: true })
              .eq("branch_id", branchId),
            supabase
              .from("bookings")
              .select("seat_id")
              .eq("branch_id", branchId)
              .eq("status", "active")
              .lte("start_date", m.end)
              .gte("end_date", m.end)
              .limit(5000),
          ]);
          if (p.error) throw p.error;
          const base = buildMonthReport({
            payments: (p.data ?? []) as { amount: number; mode: string }[],
            expenses: (e.data ?? []) as { amount: number }[],
            joined: j.count ?? 0,
            left: l.count ?? 0,
          });
          const filled = new Set(
            ((r.data ?? []) as { seat_id: string | null }[]).map((x) => x.seat_id).filter(Boolean),
          ).size;
          return { ...base, seats: s.count ?? 0, filled };
        },
      }),
  });
}

function monthLabel(key: string, lang: string) {
  const [y, m] = key.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 15)));
}

/** Draws the report as a 1080×1350 PNG (Instagram/WhatsApp portrait). All on the phone. */
async function drawReport(
  r: Report,
  v: {
    library: string;
    month: string;
    labels: Record<
      "report" | "collected" | "entries" | "expenses" | "profit" | "joined" | "left" | "seats",
      string
    >;
  },
): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  // Older phones lack roundRect: fall back to square corners.
  const rr = (x: number, y: number, w: number, h: number, r: number) =>
    typeof g.roundRect === "function" ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h);
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#4f46e5");
  bg.addColorStop(1, "#9333ea");
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // soft circles
  g.fillStyle = "rgba(255,255,255,0.08)";
  for (const [x, y, rad] of [
    [960, 120, 220],
    [80, 1250, 260],
    [1000, 900, 120],
  ] as const) {
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  }
  const font = (w: number, s: number) =>
    `${w} ${s}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  g.fillStyle = "#fff";
  g.font = font(600, 36);
  g.fillText(v.labels.report, 80, 120);
  g.font = font(800, 72);
  const lib = v.library.length > 22 ? `${v.library.slice(0, 21)}…` : v.library;
  g.fillText(lib, 80, 205);
  g.font = font(500, 40);
  g.globalAlpha = 0.85;
  g.fillText(v.month, 80, 262);
  g.globalAlpha = 1;

  // big collected card
  const card = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = "rgba(255,255,255,0.95)";
    g.beginPath();
    rr(x, y, w, h, 36);
    g.fill();
  };
  card(80, 320, 920, 300);
  g.fillStyle = "#6b7280";
  g.font = font(600, 34);
  g.fillText(v.labels.collected, 130, 395);
  g.fillStyle = "#111827";
  g.font = font(900, 110);
  g.fillText(formatINR(r.collected), 130, 520);
  g.fillStyle = "#6b7280";
  g.font = font(500, 30);
  g.fillText(
    `UPI ${formatINR(r.upi)}  ·  Cash ${formatINR(r.cash)}  ·  ${r.entries} ${v.labels.entries}`,
    130,
    580,
  );

  const tiles: [string, string, string][] = [
    [v.labels.expenses, formatINR(r.expenses), "#e11d48"],
    [v.labels.profit, formatINR(r.profit), r.profit >= 0 ? "#059669" : "#e11d48"],
    [v.labels.joined, String(r.joined), "#4f46e5"],
    [v.labels.left, String(r.left), "#ea580c"],
  ];
  tiles.forEach(([label, value, color], i) => {
    const x = 80 + (i % 2) * 470;
    const y = 660 + Math.floor(i / 2) * 230;
    card(x, y, 450, 200);
    g.fillStyle = "#6b7280";
    g.font = font(600, 30);
    g.fillText(label, x + 40, y + 70);
    g.fillStyle = color;
    g.font = font(900, 64);
    g.fillText(value, x + 40, y + 150);
  });

  // occupancy bar
  const pct = r.seats ? Math.min(100, Math.round((r.filled / r.seats) * 100)) : 0;
  card(80, 1130, 920, 120);
  g.fillStyle = "#111827";
  g.font = font(700, 30);
  g.fillText(`${v.labels.seats} ${r.filled}/${r.seats} · ${pct}%`, 130, 1180);
  g.fillStyle = "#e5e7eb";
  g.beginPath();
  rr(130, 1205, 820, 22, 11);
  g.fill();
  g.fillStyle = "#4f46e5";
  g.beginPath();
  rr(130, 1205, Math.max(22, 8.2 * pct), 22, 11);
  g.fill();

  g.fillStyle = "rgba(255,255,255,0.8)";
  g.font = font(600, 26);
  g.fillText("LibraryPro", 80, 1310);
  return new Promise((res, rej) =>
    c.toBlob((b) => (b ? res(b) : rej(new Error("png"))), "image/png"),
  );
}

const seenKey = (b: string, k: string) => `lp-report-seen-${b}-${k}`;

/**
 * 27 Dec: "har library ki monthly report ek image mein" — made inside the owner's own
 * app. In the first 7 days of a month Home shows "your <last month> report is ready";
 * it's built on the phone from 6 small reads, only when opened.
 */
export function MonthlyReportCard({ branchId, library }: { branchId: string; library: string }) {
  const { t, i18n } = useTranslation();
  const m = lastMonth();
  const day = Number(todayIST().slice(8, 10));
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(seenKey(branchId, m.key)) === "1";
    } catch {
      return false;
    }
  });
  const report = useMonthReport(branchId, open);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const month = monthLabel(m.key, i18n.language);

  useEffect(() => {
    if (!open || !report.data) return;
    let gone = false;
    let made: string | null = null;
    void drawReport(report.data, {
      library,
      month,
      labels: {
        report: t("sa27.report.imgTitle"),
        collected: t("sa27.report.collected"),
        entries: t("sa27.report.entries"),
        expenses: t("sa27.report.expenses"),
        profit: t("sa27.report.profit"),
        joined: t("sa27.report.joined"),
        left: t("sa27.report.left"),
        seats: t("sa27.report.seats"),
      },
    }).then((b) => {
      if (gone) return;
      made = URL.createObjectURL(b);
      setBlob(b);
      setUrl(made);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [open, report.data, library, month, t]);

  const fileName = `${library.replace(/[^\w]+/g, "-")}-${m.key}.png`;
  const share = async () => {
    if (!blob) return;
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: `${library} · ${month}` });
      } catch {
        /* user closed the share sheet */
      }
    } else download();
  };
  const download = () => {
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    toast(t("sa27.report.saved"));
  };
  const openIt = () => {
    setOpen(true);
    setHidden(true);
    try {
      localStorage.setItem(seenKey(branchId, m.key), "1");
    } catch {
      /* ignore */
    }
  };

  const fresh = day <= 7 && !hidden;
  return (
    <>
      <button
        type="button"
        onClick={openIt}
        className={
          fresh
            ? "bg-brand-gradient text-brand-foreground shadow-glow flex min-h-16 w-full items-center gap-3 rounded-[20px] px-4 py-3 text-left"
            : "bg-card shadow-soft flex min-h-11 w-full items-center gap-3 rounded-[20px] px-4 py-2 text-left"
        }
      >
        <FileImage className="size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">
            {t(fresh ? "sa27.report.ready" : "sa27.report.open", { month })}
          </span>
          {fresh && <span className="block text-xs opacity-90">{t("sa27.report.readyHelp")}</span>}
        </span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel={t("libraries.close")} className={dialogClass}>
          <DialogHeader className="pr-6 text-left">
            <DialogTitle>{t("sa27.report.title", { month })}</DialogTitle>
            <DialogDescription>{t("sa27.report.help")}</DialogDescription>
          </DialogHeader>
          {report.isError ? (
            <p className="text-destructive text-sm">{t("sa27.report.error")}</p>
          ) : !url ? (
            <div className="bg-muted flex aspect-[4/5] items-center justify-center rounded-2xl">
              <Loader2 className="text-muted-foreground size-6 animate-spin" aria-hidden />
            </div>
          ) : (
            <img src={url} alt={t("sa27.report.title", { month })} className="w-full rounded-2xl" />
          )}
          <div className="flex gap-2">
            <Button className="min-h-11 flex-1 rounded-full" disabled={!blob} onClick={share}>
              <Share2 aria-hidden />
              {t("sa27.report.share")}
            </Button>
            <Button
              variant="outline"
              className="min-h-11 rounded-full"
              disabled={!url}
              onClick={download}
              aria-label={t("sa27.report.download")}
            >
              <Download aria-hidden />
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
