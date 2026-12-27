import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { installWhatsAppLinks } from "@/lib/whatsapp-open";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { Toaster } from "@/components/ui/sonner";
import { THEME_INIT_SCRIPT, applyPlatformTheme } from "@/lib/theme";
import { getPublicTheme } from "@/lib/theme.functions";
import { restoreLanguage } from "@/lib/i18n";
import { registerServiceWorker } from "@/lib/register-sw";
import { listenForInstallPrompt } from "@/lib/install-app";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "LibraryPro" },
      {
        name: "description",
        content: "Run your study library from your phone: seats, students and fees in one place.",
      },
      { name: "theme-color", content: "#F2F2F0", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#1A1A1A", media: "(prefers-color-scheme: dark)" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "LibraryPro" },
      { property: "og:title", content: "LibraryPro" },
      {
        property: "og:description",
        content: "Run your study library from your phone: seats, students and fees in one place.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap",
      },
    ],
    scripts: [{ children: THEME_INIT_SCRIPT }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const THEME_CHECKED_KEY = "lp-theme-checked-at";
const THEME_CHECK_EVERY_MS = 60 * 60 * 1000;

function themeCheckDue(): boolean {
  try {
    const last = Number(localStorage.getItem(THEME_CHECKED_KEY) ?? 0);
    return !(last > 0 && Date.now() - last < THEME_CHECK_EVERY_MS);
  } catch {
    return true;
  }
}

function markThemeChecked(): void {
  try {
    localStorage.setItem(THEME_CHECKED_KEY, String(Date.now()));
  } catch {
    // storage unavailable: check again next open
  }
}

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(() => {
    listenForInstallPrompt();
    restoreLanguage();
    void registerServiceWorker();
    // Super Admin's colour + light / dark, also before login (login, join pages).
    // Checked at most once an hour per phone: the last answer is cached in localStorage and
    // applied before paint by THEME_INIT_SCRIPT, so this saves a Worker request on most opens.
    if (themeCheckDue()) {
      getPublicTheme()
        .then((theme) => {
          markThemeChecked();
          applyPlatformTheme(theme);
        })
        .catch(() => {});
    } else {
      // Re-apply the cached default (orange when none was ever picked).
      applyPlatformTheme({ accent: null, mode: null, resetAt: null });
    }
    return installWhatsAppLinks();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster position="top-center" />
    </QueryClientProvider>
  );
}
