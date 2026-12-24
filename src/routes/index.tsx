import { createFileRoute, redirect } from "@tanstack/react-router";

// Opens on login; the login screen forwards a signed-in user to their panel.
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "LibraryPro: run your study library from your phone" },
      {
        name: "description",
        content: "LibraryPro helps study library owners manage seats, students and fees.",
      },
      { property: "og:title", content: "LibraryPro: run your study library from your phone" },
      {
        property: "og:description",
        content: "LibraryPro helps study library owners manage seats, students and fees.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/login" });
  },
});
