import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { useState } from "react";
import { RequireRole, type AppRole } from "@/lib/auth";
import { getViewAs } from "@/lib/view-as";

const ALLOW: AppRole[] = ["owner", "staff"];

export const Route = createFileRoute("/app")({
  component: Layout,
});

function Layout() {
  // Super admin may open a library's dashboard in read-only view mode.
  const [allow] = useState<AppRole[]>(() => (getViewAs() ? [...ALLOW, "super_admin"] : ALLOW));
  return (
    <RequireRole allow={allow}>
      <AppShell role="owner">
        <Outlet />
      </AppShell>
    </RequireRole>
  );
}
