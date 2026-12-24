import { createFileRoute } from "@tanstack/react-router";
import { Megaphone } from "lucide-react";
import { PlaceholderPage } from "@/components/layout/PlaceholderPage";

export const Route = createFileRoute("/admin/announce")({
  head: () => ({
    meta: [
      { title: "Announce | LibraryPro" },
      { name: "description", content: "Send announcements to library owners." },
      { property: "og:title", content: "Announce | LibraryPro" },
      { property: "og:description", content: "Send announcements to library owners." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <PlaceholderPage titleKey="nav.announce" icon={Megaphone} />;
}
