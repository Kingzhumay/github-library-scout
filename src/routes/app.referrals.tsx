import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, Copy, Gift, MessageCircle, Share2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/admin-data";
import { formatINR, whatsappUrl } from "@/lib/booking-helpers";
import { useBranch } from "@/lib/branch-context";
import { isMissingColumn } from "@/lib/db-errors";
import {
  istDate,
  referralLink,
  summarizeReferrals,
  toReferralRows,
  type ReferralRow,
  type ReferralStatus,
} from "@/lib/referral-helpers";
import { isMissingReferral } from "@/lib/subscription-pricing";
import { getSupabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { STALE_MS } from "@/lib/refresh";

export const Route = createFileRoute("/app/referrals")({
  head: () => ({
    meta: [
      { title: "My referrals | LibraryPro" },
      { name: "description", content: "Share your referral link and see who joined." },
      { property: "og:title", content: "My referrals | LibraryPro" },
      { property: "og:description", content: "Share your referral link and see who joined." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

const card = "bg-card shadow-soft rounded-[20px] p-5";
/** Default reward per library (referral_rewards.amount default). */
const REWARD = 100;

type AdminRewardRow = {
  id: string;
  status: string;
  amount: number | string;
  earned_at: string | null;
  used_at: string | null;
  created_at: string | null;
  lib: { name?: string | null; city?: string | null; referred_at?: string | null } | null;
};

type RefData = { ready: boolean; code: string | null; rows: ReferralRow[]; available: number };

/** The 13E-1 migration (referral_code, referral_rewards, lp_my_referrals) isn't run yet. */
function notReady(err: { code?: string; message?: string }): boolean {
  return (
    isMissingReferral(err) ||
    isMissingColumn(err, "referral_code") ||
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    err.code === "PGRST200"
  );
}

const STATUS_STYLE: Record<ReferralStatus, { icon: typeof Clock; cls: string }> = {
  pending: { icon: Clock, cls: "bg-muted text-muted-foreground" },
  earned: { icon: Gift, cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  used: { icon: CheckCircle2, cls: "bg-primary/15 text-primary" },
  void: { icon: XCircle, cls: "bg-destructive/10 text-destructive" },
};

function Page() {
  const { t, i18n } = useTranslation();
  const { branch, isOwner, viewAs, isLoading, role } = useBranch();
  const orgId = branch?.org_id;
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const q = useQuery({
    queryKey: ["my-referrals", orgId, !!viewAs],
    enabled: !!orgId && isOwner && role !== "staff",
    staleTime: STALE_MS,
    queryFn: async (): Promise<RefData> => {
      const empty: RefData = { ready: false, code: null, rows: [], available: 0 };
      const supabase = getSupabase();
      if (!supabase) return empty;
      const org = await supabase
        .from("organizations")
        .select("referral_code")
        .eq("id", orgId!)
        .maybeSingle();
      if (org.error) {
        if (notReady(org.error)) return empty;
        throw org.error;
      }
      // Owners can't read other libraries, so they use lp_my_referrals(). The Super Admin
      // (viewing as this library) reads the rewards directly.
      const list = viewAs
        ? await supabase
            .from("referral_rewards")
            .select(
              "id, status, amount, earned_at, used_at, created_at, lib:organizations!referral_rewards_referred_org_id_fkey(name, city, referred_at)",
            )
            .eq("referrer_org_id", orgId!)
            .order("created_at", { ascending: false })
        : await supabase.rpc("lp_my_referrals");
      if (list.error) {
        if (notReady(list.error)) return empty;
        throw list.error;
      }
      const raw = viewAs
        ? ((list.data ?? []) as unknown as AdminRewardRow[]).map((r) => {
            const lib = r.lib ?? {};
            return {
              ...r,
              library_name: lib.name ?? null,
              city: lib.city ?? null,
              joined_at: lib.referred_at ?? r.created_at ?? null,
            };
          })
        : list.data;
      const avail = await supabase.rpc("lp_referral_available", { o: orgId! });
      const n = avail.error ? 0 : Number(avail.data);
      return {
        ready: true,
        code: (org.data as { referral_code?: string | null } | null)?.referral_code ?? null,
        rows: toReferralRows(raw),
        available: Number.isFinite(n) && n > 0 ? n : 0,
      };
    },
  });

  const title = (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">{t("referrals.title")}</h1>
      <p className="text-muted-foreground mt-2 text-sm">
        {t("referrals.subtitle", { amount: formatINR(REWARD) })}
      </p>
    </div>
  );

  if (isLoading || (orgId && q.isLoading)) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-44 rounded-[20px]" />
        <Skeleton className="h-40 rounded-[20px]" />
      </div>
    );
  }

  if (!isOwner || role === "staff") {
    return (
      <div className="space-y-6">
        {title}
        <section className={cn(card, "text-center")}>
          <p className="text-muted-foreground text-sm">{t("referrals.ownerOnly")}</p>
        </section>
      </div>
    );
  }

  if (q.isError) {
    return (
      <div className="space-y-6">
        {title}
        <section className={cn(card, "text-center")}>
          <p className="text-destructive text-sm">{t("referrals.loadError")}</p>
          <Button
            variant="outline"
            className="mt-4 min-h-11 rounded-full"
            onClick={() => void q.refetch()}
          >
            {t("libraries.retry")}
          </Button>
        </section>
      </div>
    );
  }

  const d = q.data;
  if (!d?.ready || !d.code) {
    return (
      <div className="space-y-6">
        {title}
        <section className={cn(card, "text-center")}>
          <Gift className="text-muted-foreground mx-auto size-8" strokeWidth={1.5} aria-hidden />
          <p className="text-muted-foreground mt-3 text-sm">{t("referrals.notReady")}</p>
        </section>
      </div>
    );
  }

  const link = origin ? referralLink(origin, d.code) : "";
  const s = summarizeReferrals(d.rows);
  const shareText = t("referrals.shareText", {
    library: branch?.name ?? "",
    code: d.code,
    link,
  });

  const copy = (text: string, done: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(
      () => toast(done),
      () => toast.error(t("referrals.copyFailed")),
    );
  };
  const shareWhatsApp = () =>
    window.open(whatsappUrl(null, shareText), "_blank", "noopener,noreferrer");
  const shareOther = () => {
    if (typeof navigator.share === "function") {
      void navigator.share({ text: shareText }).catch(() => undefined);
    } else copy(shareText, t("referrals.messageCopied"));
  };

  return (
    <div className="space-y-5">
      {title}

      <section className={cn(card, "space-y-4")} aria-labelledby="ref-code">
        <div>
          <p id="ref-code" className="text-muted-foreground text-sm">
            {t("referrals.yourCode")}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span className="font-mono text-3xl font-bold tracking-[0.2em]">{d.code}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-11 rounded-full"
              aria-label={t("referrals.copyCode")}
              onClick={() => copy(d.code!, t("referrals.codeCopied"))}
            >
              <Copy className="size-5" strokeWidth={1.75} aria-hidden />
            </Button>
          </div>
        </div>
        <div>
          <p className="text-muted-foreground text-sm">{t("referrals.yourLink")}</p>
          <div className="bg-muted mt-1 flex min-h-11 items-center gap-2 rounded-full pr-1 pl-4">
            <span className="min-w-0 flex-1 truncate text-sm">{link}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-10 shrink-0 rounded-full"
              aria-label={t("referrals.copyLink")}
              onClick={() => copy(link, t("referrals.linkCopied"))}
            >
              <Copy className="size-4" strokeWidth={1.75} aria-hidden />
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            className="min-h-12 flex-1 rounded-full bg-[#25D366] text-base text-white hover:bg-[#1ebe5b]"
            onClick={shareWhatsApp}
            disabled={!link}
          >
            <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
            {t("referrals.shareWhatsApp")}
          </Button>
          <Button
            variant="outline"
            className="min-h-12 rounded-full text-base"
            onClick={shareOther}
            disabled={!link}
          >
            <Share2 className="size-5" strokeWidth={1.75} aria-hidden />
            {t("referrals.shareOther")}
          </Button>
        </div>
      </section>

      <section className="grid grid-cols-3 gap-3" aria-label={t("referrals.summary")}>
        {[
          { label: t("referrals.statJoined"), value: String(s.joined) },
          { label: t("referrals.statWaiting"), value: String(s.pending) },
          { label: t("referrals.statReady"), value: formatINR(d.available) },
        ].map((x) => (
          <div key={x.label} className="bg-card shadow-soft rounded-[20px] p-4 text-center">
            <p className="text-xl font-bold">{x.value}</p>
            <p className="text-muted-foreground mt-1 text-xs">{x.label}</p>
          </div>
        ))}
      </section>

      {d.available > 0 && !viewAs && (
        <section className="flex flex-col gap-3 rounded-[20px] bg-emerald-500/10 p-5 sm:flex-row sm:items-center">
          <p className="flex-1 text-sm">
            {t("referrals.readyHelp", { amount: formatINR(d.available) })}
          </p>
          <Button asChild className="min-h-11 rounded-full">
            <Link to="/app/subscription">{t("referrals.useNow")}</Link>
          </Button>
        </section>
      )}

      <section className={cn(card, "space-y-3")} aria-labelledby="ref-how">
        <h2 id="ref-how" className="font-semibold">
          {t("referrals.howTitle")}
        </h2>
        <ol className="text-muted-foreground list-decimal space-y-1 pl-5 text-sm">
          <li>{t("referrals.how1")}</li>
          <li>{t("referrals.how2")}</li>
          <li>{t("referrals.how3", { amount: formatINR(REWARD) })}</li>
        </ol>
      </section>

      <section className={cn(card, "space-y-3")} aria-labelledby="ref-list">
        <h2 id="ref-list" className="font-semibold">
          {t("referrals.listTitle")}
        </h2>
        {d.rows.length === 0 ? (
          <p className="text-muted-foreground py-4 text-center text-sm">{t("referrals.empty")}</p>
        ) : (
          <ul className="divide-border divide-y">
            {d.rows.map((r) => {
              const st = STATUS_STYLE[r.status];
              const when =
                r.status === "used" ? r.used_at : r.status === "earned" ? r.earned_at : r.joined_at;
              return (
                <li key={r.id} className="flex items-start gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {r.library_name || t("referrals.unknownLibrary")}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {[
                        r.city,
                        t("referrals.joinedOn", {
                          date: formatDate(istDate(r.joined_at), i18n.language),
                        }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
                        st.cls,
                      )}
                    >
                      <st.icon className="size-3.5" strokeWidth={2} aria-hidden />
                      {t(`referrals.status.${r.status}`, { amount: formatINR(r.amount) })}
                    </span>
                    {r.status !== "pending" && when && (
                      <p className="text-muted-foreground mt-1 text-xs">
                        {formatDate(istDate(when), i18n.language)}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {s.usedAmount > 0 && (
          <p className="text-muted-foreground text-xs">
            {t("referrals.usedTotal", { amount: formatINR(s.usedAmount) })}
          </p>
        )}
      </section>
    </div>
  );
}
