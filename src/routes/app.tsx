import { Outlet, createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/layout/AppShell";
import { useState } from "react";
import { RequireRole, type AppRole } from "@/lib/auth";
import { getViewAs } from "@/lib/view-as";

const ALLOW: AppRole[] = ["owner", "staff"];

export const Route = createFileRoute("/app")({
  // Login-only pages: render in the browser, not on the Worker. Keeps each request far
  // under the Cloudflare Free 10 ms CPU limit (the shell needs the session anyway).
  ssr: false,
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
