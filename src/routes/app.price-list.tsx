import { Link, createFileRoute } from "@tanstack/react-router";
import { Clock, MapPin, MessageCircle, Pencil, Phone, Printer, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UpiQr } from "@/components/owner/UpiQr";
import { useBranch } from "@/lib/branch-context";
import { useShifts } from "@/lib/branch-queries";
import { formatINR } from "@/lib/booking-helpers";
import { useFeePlans } from "@/lib/fee-plan-queries";
import { useLibraryName } from "@/lib/booking-queries";
import { readMessageSettings } from "@/lib/message-templates";
import { bitsInMask } from "@/lib/seat-helpers";
import type { FeePlan } from "@/lib/fee-plan-helpers";

export const Route = createFileRoute("/app/price-list")({
  head: () => ({
    meta: [
      { title: "Price list | LibraryPro" },
      { name: "description", content: "Your library's plans, shifts and UPI QR to show students." },
      { property: "og:title", content: "Price list | LibraryPro" },
      {
        property: "og:description",
        content: "Your library's plans, shifts and UPI QR to show students.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

/** "06:00:00" → "6:00 AM". */
function time12(t: string): string {
  const [h = 0, m = 0] = t.slice(0, 5).split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, "0")} ${ap}`;
}

/**
 * Read-only price list to show students (or screenshot / share): library details,
 * shifts with timings, every active plan, and the library's UPI QR. Edit on Plans & shifts.
 */
function Page() {
  const { t } = useTranslation();
  const { branch, isOwner, limits, isLoading, isError } = useBranch();
  const plans = useFeePlans(branch?.id);
  const shifts = useShifts(branch?.id);
  const orgName = useLibraryName(branch?.org_id);

  if (isLoading || plans.isLoading || shifts.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-28 rounded-[24px]" />
        <Skeleton className="h-40 rounded-[20px]" />
        <Skeleton className="h-64 rounded-[20px]" />
      </div>
    );
  }
  if (isError || !branch) {
    return (
      <section className="bg-card shadow-soft rounded-lg px-6 py-10 text-center">
        <h1 className="text-2xl font-bold tracking-tight">{t("priceList.title")}</h1>
        <p className="text-muted-foreground mt-3 text-sm">{t("seats.noBranch")}</p>
      </section>
    );
  }

  const ms = readMessageSettings(branch.seat_colors);
  const name = ms.libraryName || orgName.data || branch.name;
  const address = ms.address || branch.address || "";
  const upi = ms.upi || branch.upi_id || "";
  const rules = ms.rules || branch.rules_text || "";
  const shiftList = shifts.data ?? [];
  const rows = (plans.data?.rows ?? []).filter((p) => p.active);
  const monthly = rows.filter((p) => p.kind === "monthly");
  const trials = rows.filter((p) => p.kind === "trial");
  const shiftNames = (mask: number | null) =>
    mask
      ? bitsInMask(mask)
          .map((b) => shiftList.find((s) => s.bit === b)?.name ?? `#${b}`)
          .join(" + ")
      : t("feePlans.anyShift");
  const cheapest = monthly.length ? Math.min(...monthly.map((p) => p.price)) : null;

  const lineFor = (p: FeePlan) =>
    p.kind === "trial"
      ? `• ${p.name}: ${formatINR(p.price)}/${t("priceList.day")} (${p.days ?? 0} ${t("home.daysShort")})`
      : `• ${p.name}: ${formatINR(p.price)} / ${p.months ?? 1} ${t("priceList.month")} · ${shiftNames(p.slot_mask)}` +
        (p.locker_fee > 0
          ? ` · ${t("feePlans.lockerLine", { fee: formatINR(p.locker_fee) })}`
          : "");
  const shareText = [
    `📚 *${name}* | ${t("priceList.title")}`,
    address ? `📍 ${address}` : "",
    ms.timing ? `🕒 ${ms.timing}` : "",
    "",
    ...(shiftList.length
      ? [
          `*${t("priceList.shifts")}*`,
          ...shiftList.map((s) => `• ${s.name}: ${time12(s.start_time)} – ${time12(s.end_time)}`),
          "",
        ]
      : []),
    `*${t("priceList.plans")}*`,
    ...rows.map(lineFor),
    "",
    upi ? `💳 UPI: ${upi}` : "",
    ms.contact ? `📞 ${ms.contact}` : "",
  ]
    .filter((l, i, a) => l !== "" || (i > 0 && a[i - 1] !== ""))
    .join("\n")
    .trim();

  return (
    <div className="space-y-4 print:space-y-3">
      {/* Header */}
      <section className="bg-primary text-primary-foreground relative overflow-hidden rounded-[24px] p-5 sm:p-6">
        <p className="text-xs font-semibold tracking-widest uppercase opacity-80">
          {t("priceList.title")}
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight break-words sm:text-3xl">{name}</h1>
        <div className="mt-3 grid gap-1.5 text-sm opacity-95">
          {address && (
            <p className="flex items-start gap-2 break-words">
              <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
              {address}
            </p>
          )}
          {ms.timing && (
            <p className="flex items-center gap-2">
              <Clock className="size-4 shrink-0" aria-hidden />
              {ms.timing}
            </p>
          )}
          {ms.contact && (
            <p className="flex items-center gap-2">
              <Phone className="size-4 shrink-0" aria-hidden />
              {ms.contact}
            </p>
          )}
        </div>
        {cheapest !== null && (
          <p className="bg-primary-foreground/15 mt-4 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold">
            <Sparkles className="size-4" aria-hidden />
            {t("priceList.from", { price: formatINR(cheapest) })}
          </p>
        )}
      </section>

      <div className="flex flex-wrap gap-2 print:hidden">
        <Button asChild className="min-h-11 flex-1 rounded-full sm:flex-none">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle strokeWidth={1.75} aria-hidden />
            {t("priceList.share")}
          </a>
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 rounded-full"
          onClick={() => window.print()}
        >
          <Printer strokeWidth={1.75} aria-hidden />
          {t("priceList.print")}
        </Button>
        {isOwner && limits.on.setup && (
          <Button asChild variant="ghost" className="min-h-11 rounded-full">
            <Link to="/app/plans">
              <Pencil strokeWidth={1.75} aria-hidden />
              {t("priceList.edit")}
            </Link>
          </Button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          {/* Shifts */}
          {shiftList.length > 0 && (
            <section className="bg-card shadow-soft rounded-[20px] p-5">
              <h2 className="text-lg font-bold">{t("priceList.shifts")}</h2>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {shiftList.map((s) => (
                  <li key={s.id} className="bg-muted flex items-center gap-3 rounded-2xl px-4 py-3">
                    <Clock
                      className="text-primary size-5 shrink-0"
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="font-semibold break-words">{s.name}</p>
                      <p className="text-muted-foreground text-sm tabular-nums">
                        {time12(s.start_time)} – {time12(s.end_time)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Plans */}
          <section className="bg-card shadow-soft rounded-[20px] p-5">
            <h2 className="text-lg font-bold">{t("priceList.plans")}</h2>
            {rows.length === 0 ? (
              <p className="text-muted-foreground mt-3 text-sm">{t("priceList.noPlans")}</p>
            ) : (
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {monthly.map((p) => (
                  <li key={p.id} className="flex flex-col rounded-2xl border p-4">
                    <p className="font-semibold break-words">{p.name}</p>
                    <p className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums">
                      {formatINR(p.price)}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {t("priceList.forMonths", { count: p.months ?? 1 })}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      <span className="bg-primary/10 text-primary rounded-full px-2.5 py-1 text-xs font-semibold break-words">
                        {shiftNames(p.slot_mask)}
                      </span>
                      {p.locker_fee > 0 && (
                        <span className="bg-muted rounded-full px-2.5 py-1 text-xs font-medium">
                          {t("feePlans.lockerLine", { fee: formatINR(p.locker_fee) })}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
                {trials.map((p) => (
                  <li key={p.id} className="flex flex-col rounded-2xl border border-dashed p-4">
                    <p className="font-semibold break-words">{p.name}</p>
                    <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums">
                      {formatINR(p.price)}
                      <span className="text-muted-foreground text-sm font-medium">
                        {" "}
                        / {t("priceList.day")}
                      </span>
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {t("priceList.trialFor", { count: p.days ?? 0 })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* UPI */}
        <section className="bg-card shadow-soft h-fit rounded-[20px] p-5 text-center">
          <h2 className="text-lg font-bold">{t("priceList.payHere")}</h2>
          <div className="mt-3 flex justify-center">
            {upi || branch.upi_qr ? (
              <UpiQr upiId={upi || branch.upi_id} qr={branch.upi_qr} payee={name} />
            ) : (
              <p className="text-muted-foreground text-sm">{t("feePlans.qrEmpty")}</p>
            )}
          </div>
          {rules && (
            <div className="bg-muted mt-4 rounded-2xl p-3 text-left">
              <p className="text-sm font-semibold">{t("priceList.rules")}</p>
              <p className="text-muted-foreground mt-1 text-sm break-words whitespace-pre-line">
                {rules}
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
