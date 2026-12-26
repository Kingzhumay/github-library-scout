import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { BackupPanel } from "@/components/layout/BackupPanel";
import { RestorePanel } from "@/components/layout/RestorePanel";

export const Route = createFileRoute("/admin/backup")({
  head: () => ({
    meta: [
      { title: "Backup | LibraryPro" },
      {
        name: "description",
        content: "Download a backup file of all libraries or restore from one.",
      },
      { property: "og:title", content: "Backup | LibraryPro" },
      {
        property: "og:description",
        content: "Download a backup file of all libraries or restore from one.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">{t("menu.backup")}</h1>
      <BackupPanel scope={{ kind: "platform" }} />
      <RestorePanel isAdmin />
    </div>
  );
}
