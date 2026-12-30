import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { STALE_MS } from "@/lib/refresh";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  // Step 6.5: every query is fresh for 5 min (exceptions in NEXT_PROMPT.md).
  // Refresh / pull-to-refresh ignores this and loads what is on screen at once.
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: STALE_MS } } });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
