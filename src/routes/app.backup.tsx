import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { BackupPanel } from "@/components/layout/BackupPanel";
import { RestorePanel } from "@/components/layout/RestorePanel";
import { useBranch } from "@/lib/branch-context";
import { getSupabase } from "@/lib/supabase";

export const Route = createFileRoute("/app/backup")({
  head: () => ({
    meta: [
      { title: "Backup | LibraryPro" },
      { name: "description", content: "Download a backup file of your library's data." },
      { property: "og:title", content: "Backup | LibraryPro" },
      { property: "og:description", content: "Download a backup file of your library's data." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  const { branch, isOwner, viewAs, isLoading, role, limits, limitsReady } = useBranch();
  const orgId = branch?.org_id;
  const org = useQuery({
    queryKey: ["backup-org-name", orgId],
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data } = await supabase
        .from("organizations")
        .select("name")
        .eq("id", orgId!)
        .maybeSingle();
      return (data?.name as string | undefined) ?? null;
    },
  });

  if (isLoading) return <Skeleton className="h-64 w-full rounded-[20px]" />;
  if (!isOwner || role === "staff" || !orgId)
    return <p className="text-muted-foreground p-4 text-sm">{t("backup.ownerOnly")}</p>;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">{t("menu.backup")}</h1>
      <BackupPanel
        scope={{ kind: "org", orgId, orgName: org.data ?? viewAs?.name ?? null }}
        audit={!viewAs}
      />
      {/* Super Admin "view" mode is read-only: restore is on /admin/backup instead. */}
      {!viewAs && (
        <RestorePanel
          isAdmin={false}
          orgId={orgId}
          writable={!limitsReady || limits.writable}
          audit
        />
      )}
    </div>
  );
}
