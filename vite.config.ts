// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

// Version shown in the footer: build date (UTC) + short commit on Cloudflare Workers Builds.
const buildSha = (process.env["WORKERS_CI_COMMIT_SHA"] ?? "").slice(0, 7);
const buildDay = new Date().toISOString().slice(0, 10).replaceAll("-", ".");
const APP_VERSION = buildSha ? `${buildDay} (${buildSha})` : buildDay;

// Step 7.2: nitro plugin that handles the Cloudflare cron ("scheduled") event. `plugins` is a
// normal nitro option the wrapper forwards; its narrow type doesn't list it, hence the cast.
const nitroOptions = { plugins: ["./src/nitro-cron-plugin.ts"] } as unknown as { preset?: string };

export default defineConfig({
  nitro: nitroOptions,
  vite: {
    define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
    plugins: [
      // Offline support. The worker is registered only by src/lib/register-sw.ts.
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        manifest: false,
        filename: "sw.js",
        outDir: "dist/client",
        devOptions: { enabled: false },
        workbox: {
          navigateFallback: null,
          // Step 7.1: push + notification tap handlers (public/push-sw.js).
          importScripts: ["push-sw.js"],
          globPatterns: ["**/*.{js,css,svg,png,webmanifest,woff2}"],
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" && !url.pathname.startsWith("/~oauth"),
              handler: "NetworkFirst",
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && url.pathname.startsWith("/assets/"),
              handler: "CacheFirst",
              options: { cacheName: "librarypro-assets" },
            },
          ],
        },
      }),
    ],
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
