import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/layout/LegalPage";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of use | LibraryPro" },
      {
        name: "description",
        content: "The terms for using LibraryPro: accounts, plans, payments and referrals.",
      },
      { property: "og:title", content: "Terms of use | LibraryPro" },
      {
        property: "og:description",
        content: "The terms for using LibraryPro: accounts, plans, payments and referrals.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <LegalPage kind="terms" />,
});
