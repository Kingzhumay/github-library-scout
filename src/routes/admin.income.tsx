import { createFileRoute } from "@tanstack/react-router";
import { IndianRupee } from "lucide-react";
import { PlaceholderPage } from "@/components/layout/PlaceholderPage";

export const Route = createFileRoute("/admin/income")({
  head: () => ({
    meta: [
      { title: "Income | LibraryPro" },
      { name: "description", content: "Income from library plans." },
      { property: "og:title", content: "Income | LibraryPro" },
      { property: "og:description", content: "Income from library plans." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <PlaceholderPage titleKey="nav.income" icon={IndianRupee} />;
}
