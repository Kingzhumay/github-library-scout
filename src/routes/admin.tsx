import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { RequireRole, type AppRole } from "@/lib/auth";

const ALLOW: AppRole[] = ["super_admin"];

export const Route = createFileRoute("/admin")({
  // Login-only pages: render in the browser, not on the Worker. Keeps each request far
  // under the Cloudflare Free 10 ms CPU limit (the shell needs the session anyway).
  ssr: false,
  component: Layout,
});

function Layout() {
  return (
    <RequireRole allow={ALLOW}>
      <AppShell role="admin">
        <Outlet />
      </AppShell>
    </RequireRole>
  );
}
