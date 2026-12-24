import { createFileRoute } from "@tanstack/react-router";
import { Home } from "lucide-react";
import { PlaceholderPage } from "@/components/layout/PlaceholderPage";

export const Route = createFileRoute("/app/")({
  head: () => ({
    meta: [
      { title: "Home | LibraryPro" },
      { name: "description", content: "Today at a glance for your library: seats, students and fees." },
      { property: "og:title", content: "Home | LibraryPro" },
      { property: "og:description", content: "Today at a glance for your library: seats, students and fees." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <PlaceholderPage titleKey="nav.home" icon={Home} />;
}
