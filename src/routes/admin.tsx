import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { RequireRole, type AppRole } from "@/lib/auth";

const ALLOW: AppRole[] = ["super_admin"];

export const Route = createFileRoute("/admin")({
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
