import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Megaphone, Pin } from "lucide-react";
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
  const read = q.data?.read;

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
          ) : rows.length === 0 && purgeReminder ? null : rows.length === 0 ? (
            <div className="bg-card shadow-soft rounded-[20px] px-5 py-10 text-center">
              <Megaphone
                className="text-muted-foreground mx-auto size-8"
                strokeWidth={1.75}
                aria-hidden
              />
              <p className="text-muted-foreground mt-3 text-sm">{t("announce.feedEmpty")}</p>
            </div>
          ) : (
            rows.map((a) => {
              const isNew = !!read && !read.has(a.id);
              return (
                <article key={a.id} className="bg-card shadow-soft rounded-[20px] p-4">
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
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
