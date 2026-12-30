import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { BadgePercent, Megaphone, Pin, Rocket } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDateTimeIST, sortAnnouncements } from "@/lib/income-helpers";
import { useMyAnnouncements } from "@/lib/income-queries";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import type { PurgeReminder } from "@/lib/purge-helpers";
import { PurgeReminderCard } from "@/components/owner/PurgeReminder";
import { OfferPrices, type PricedPlan } from "@/components/admin/OfferPrices";
import { AnnouncementBanner } from "@/components/layout/AnnouncementBanner";
import { isBanner } from "@/lib/banner-styles";
import { UpdateCard } from "@/components/layout/UpdateCard";
import { parseHighlights, summaryFromMessage } from "@/lib/release-notes";
import { FestivalChip, FestivalDoodle } from "@/components/admin/FestivalDoodle";
import { formatDate, todayIST } from "@/lib/admin-data";
import { formatINR } from "@/lib/booking-helpers";
import { offerStatus } from "@/lib/offer-helpers";
import type { Offer } from "@/lib/subscription-pricing";
import { STALE_MS } from "@/lib/refresh";

/** Running Super Admin offers (RLS only returns live ones to owners) with plan prices. */
function useRunningOffers(enabled: boolean) {
  return useQuery({
    queryKey: ["offers", "feed"],
    enabled,
    staleTime: STALE_MS,
    queryFn: async (): Promise<{ offers: Offer[]; plans: PricedPlan[] }> => {
      const supabase = getSupabase();
      if (!supabase) return { offers: [], plans: [] };
      const [o, p] = await Promise.all([
        supabase
          .from("offers")
          .select(
            "id, name, kind, value, plan_ids, start_date, end_date, max_uses, used_count, active",
          ),
        supabase.from("plans").select("id, name, price").eq("active", true).order("price"),
      ]);
      // Offers table missing (old database) or no permission: just show no offers.
      if (o.error || p.error) return { offers: [], plans: [] };
      const today = todayIST();
      return {
        offers: ((o.data ?? []) as Offer[]).filter((x) => offerStatus(x, today) === "running"),
        plans: (p.data ?? []) as PricedPlan[],
      };
    },
  });
}

export function useUnreadAnnouncements(orgId: string | undefined) {
  const q = useMyAnnouncements(orgId);
  const rows = q.data?.rows ?? [];
  const read = q.data?.read ?? new Set<string>();
  return { query: q, unread: rows.filter((r) => !read.has(r.id)).length };
}

/** Owner/staff feed of active announcements; opening it marks them read. */
export function AnnouncementsSheet({
  orgId,
  open,
  onOpenChange,
  purgeReminder,
  onPurgeSeen,
}: {
  orgId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Step 14B recycle-bin reminder, shown first while it applies. */
  purgeReminder?: PurgeReminder | null;
  onPurgeSeen?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const q = useMyAnnouncements(orgId);
  const rows = sortAnnouncements(q.data?.rows ?? []);
  // Feature updates sit in their own "What's new" group below notices, so the two never mix.
  const notices = rows.filter((a) => a.kind !== "update");
  const updates = rows.filter((a) => a.kind === "update");
  const read = q.data?.read;
  const offers = useRunningOffers(open && !!orgId);

  const markRead = async (ids: string[]) => {
    const supabase = getSupabase();
    if (!supabase || !orgId || ids.length === 0) return;
    const { error } = await supabase.from("announcement_reads").upsert(
      ids.map((id) => ({ announcement_id: id, org_id: orgId })),
      { onConflict: "announcement_id,org_id", ignoreDuplicates: true },
    );
    if (!error) await queryClient.invalidateQueries({ queryKey: ["announcements", "mine", orgId] });
  };

  // Opening the bell counts as seeing the reminder (banner and dot hide until the next stage).
  useEffect(() => {
    if (open && purgeReminder) onPurgeSeen?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, purgeReminder?.key]);

  useEffect(() => {
    if (!open || !read) return;
    const unread = (q.data?.rows ?? []).filter((r) => !read.has(r.id)).map((r) => r.id);
    // Opening the feed counts as reading it; the "new" dot stays until next open.
    void markRead(unread);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, q.data]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="bg-background w-full max-w-md overflow-y-auto border-0 p-0 sm:max-w-md"
      >
        <SheetHeader className="p-5 pb-2 text-left">
          <SheetTitle>{t("menu.announcements")}</SheetTitle>
          <SheetDescription>{t("announce.feedHelp")}</SheetDescription>
        </SheetHeader>
        <div className="space-y-3 p-5 pt-2">
          {purgeReminder && (
            <PurgeReminderCard reminder={purgeReminder} onOpenBackup={() => onOpenChange(false)} />
          )}
          {(offers.data?.offers ?? []).map((o) => (
            <article
              key={o.id}
              className="bg-card shadow-soft border-primary/30 relative isolate overflow-hidden rounded-[20px] border-2 p-4 pt-5"
            >
              <FestivalDoodle name={o.name} startDate={o.start_date} />
              <FestivalChip name={o.name} startDate={o.start_date} />
              <h3 className="relative flex items-center gap-2 font-semibold">
                <BadgePercent
                  className="text-primary size-4 shrink-0"
                  strokeWidth={1.75}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">{o.name}</span>
                <span className="bg-primary text-primary-foreground rounded-full px-2 py-0.5 text-[10px] font-bold">
                  {t("x26.feedOffer.badge")}
                </span>
              </h3>
              <p className="mt-1 text-lg font-bold">
                {o.kind === "percent"
                  ? t("offers.percentOff", { value: Number(o.value) })
                  : t("offers.flatOff", { amount: formatINR(Number(o.value)) })}
              </p>
              <OfferPrices
                className="mt-2"
                kind={o.kind}
                value={Number(o.value)}
                plans={offers.data?.plans ?? []}
                planIds={o.plan_ids ?? []}
              />
              <p className="text-muted-foreground mt-2 text-xs">
                {t("x26.feedOffer.till", { date: formatDate(o.end_date, i18n.language) })}
              </p>
              <Button asChild className="mt-3 min-h-11 w-full rounded-full">
                <Link to="/app/subscription" onClick={() => onOpenChange(false)}>
                  {t("x26.feedOffer.cta")}
                </Link>
              </Button>
            </article>
          ))}
          {q.isLoading ? (
            Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-[20px]" />
            ))
          ) : q.isError ? (
            <div className="bg-card shadow-soft rounded-[20px] p-5 text-center">
              <p className="text-destructive text-sm">{t("announce.loadError")}</p>
              <Button
                variant="outline"
                className="mt-3 min-h-11 rounded-full"
                onClick={() => q.refetch()}
              >
                {t("libraries.retry")}
              </Button>
            </div>
          ) : rows.length === 0 &&
            (purgeReminder || (offers.data?.offers.length ?? 0) > 0) ? null : rows.length === 0 ? (
            <div className="bg-card shadow-soft rounded-[20px] px-5 py-10 text-center">
              <Megaphone
                className="text-muted-foreground mx-auto size-8"
                strokeWidth={1.75}
                aria-hidden
              />
              <p className="text-muted-foreground mt-3 text-sm">{t("announce.feedEmpty")}</p>
            </div>
          ) : (
            <>
              {notices.map((a) => {
                const isNew = !!read && !read.has(a.id);
                return (
                  <article key={a.id} className="bg-card shadow-soft rounded-[20px] p-4">
                    {isBanner(a.banner) && (
                      <div className="mb-3">
                        <AnnouncementBanner style={a.banner} title={a.title} />
                      </div>
                    )}
                    <h3 className="flex items-center gap-2 font-semibold">
                      {a.pinned && (
                        <Pin
                          className="text-primary size-4 shrink-0"
                          strokeWidth={1.75}
                          aria-label={t("announce.pinned")}
                        />
                      )}
                      <span className="min-w-0 flex-1">{a.title}</span>
                      {isNew && (
                        <span
                          className={cn(
                            "bg-destructive text-destructive-foreground rounded-full px-2 py-0.5 text-[10px] font-bold",
                          )}
                        >
                          {t("announce.new_badge")}
                        </span>
                      )}
                    </h3>
                    <p className="text-muted-foreground mt-1 text-sm whitespace-pre-line">
                      {a.message}
                    </p>
                    <p className="text-muted-foreground mt-2 text-xs">
                      {formatDateTimeIST(a.created_at, i18n.language)}
                    </p>
                  </article>
                );
              })}
              {updates.length > 0 && (
                <h3 className="text-muted-foreground flex items-center gap-2 pt-2 text-xs font-bold tracking-wide uppercase">
                  <Rocket className="size-4" strokeWidth={1.75} aria-hidden />
                  {t("upd.feedHeading")}
                </h3>
              )}
              {updates.map((a) => {
                const hl = parseHighlights(a.highlights);
                return (
                  <UpdateCard
                    key={a.id}
                    title={a.title}
                    summary={summaryFromMessage(a.message, hl)}
                    highlights={hl}
                    pinned={a.pinned}
                    isNew={!!read && !read.has(a.id)}
                    date={formatDateTimeIST(a.created_at, i18n.language)}
                  />
                );
              })}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
