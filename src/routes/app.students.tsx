import { createFileRoute } from "@tanstack/react-router";
import { Users } from "lucide-react";
import { PlaceholderPage } from "@/components/layout/PlaceholderPage";

export const Route = createFileRoute("/app/students")({
  head: () => ({
    meta: [
      { title: "Students | LibraryPro" },
      { name: "description", content: "Your library's students and their bookings." },
      { property: "og:title", content: "Students | LibraryPro" },
      { property: "og:description", content: "Your library's students and their bookings." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
});

function Page() {
  return <PlaceholderPage titleKey="nav.students" icon={Users} />;
}
