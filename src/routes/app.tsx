import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { RequireRole, type AppRole } from "@/lib/auth";

const ALLOW: AppRole[] = ["owner", "staff"];

export const Route = createFileRoute("/app")({
  component: Layout,
});

function Layout() {
  return (
    <RequireRole allow={ALLOW}>
      <AppShell role="owner">
        <Outlet />
      </AppShell>
    </RequireRole>
  );
}
