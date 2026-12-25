import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/layout/LegalPage";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy policy | LibraryPro" },
      {
        name: "description",
        content: "What LibraryPro stores about libraries and students, and why.",
      },
      { property: "og:title", content: "Privacy policy | LibraryPro" },
      {
        property: "og:description",
        content: "What LibraryPro stores about libraries and students, and why.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <LegalPage kind="privacy" />,
});
