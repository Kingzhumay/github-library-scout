import { createFileRoute } from "@tanstack/react-router";
import { Wallet } from "lucide-react";
import { PlaceholderPage } from "@/components/layout/PlaceholderPage";

export const Route = createFileRoute("/app/fees")({
  head: () => ({
    meta: [
      { title: "Fees | LibraryPro" },
      { name: "description", content: "Fees collected and students with dues." },
      { property: "og:title", content: "Fees | LibraryPro" },
      { property: "og:description", content: "Fees collected and students with dues." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <PlaceholderPage titleKey="nav.fees" icon={Wallet} />;
}
