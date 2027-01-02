import { useCallback } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useTranslation } from "react-i18next";
import { LanguageToggle } from "@/components/layout/LanguageToggle";
import { Logo } from "@/components/layout/Logo";
import { PublicSeatMapView } from "@/components/seatmap/PublicSeatMapView";
import { getPublicSeatMap } from "@/lib/seat-map.functions";
import { isBranchId } from "@/lib/seat-map-view";

export const Route = createFileRoute("/map/$branchId")({
  head: () => ({
    meta: [
      { title: "Free seats | LibraryPro" },
      { name: "description", content: "See today's free and occupied seats of this library." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Free seats | LibraryPro" },
      {
        property: "og:description",
        content: "See today's free and occupied seats of this library.",
      },
    ],
  }),
  component: PublicMapPage,
});

/**
 * Step 9.1b — the page behind a library's entrance QR: free / occupied seats per shift,
 * no login. Data = `getPublicSeatMap` (9.1a, Cloudflare cache 60 s).
 */
function PublicMapPage() {
  const { branchId } = Route.useParams();
  const { t } = useTranslation();
  const fn = useServerFn(getPublicSeatMap);
  const load = useCallback((id: string) => fn({ data: { branchId: id } }), [fn]);

  return (
    <div className="bg-background flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
      <div className="mx-auto flex w-full max-w-md items-center justify-between">
        <Logo />
        <LanguageToggle />
      </div>
      <main className="mx-auto w-full max-w-md flex-1 py-6">
        <div className="bg-card shadow-soft rounded-lg p-4">
          {isBranchId(branchId) ? (
            <PublicSeatMapView branchId={branchId} load={load} showNames />
          ) : (
            <p role="alert" className="text-sm font-medium">
              {t("x91b.err.LP_NOT_FOUND")}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
