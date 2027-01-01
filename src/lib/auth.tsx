import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getSupabase } from "@/lib/supabase";
import { clearVersionCache } from "@/lib/version-cache";
import { forgetPushOnLogout } from "@/lib/push-client";
import { forgetBranchOrgs } from "@/lib/versioned-query";
import { clearIconBadge } from "@/lib/app-badge";
import { clearSessionTag } from "@/lib/student-session";

export type AppRole = "super_admin" | "owner" | "staff" | "student";
export type Profile = { role: AppRole; org_id: string | null; must_change_password: boolean };

/** Reads the signed-in user's profile. Returns null when signed out or no profile row exists. */
export async function fetchMyProfile(): Promise<Profile | null> {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("role, org_id, must_change_password")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error) throw error;
  return (data as Profile | null) ?? null;
}

/** Where a signed-in user belongs. */
export function homeFor(
  profile: Profile,
): "/admin" | "/app" | "/change-password" | "/student-login" {
  // Step 8.2b: students have no owner screens; their page is the student login (8.7 shell later).
  if (profile.role === "student") return "/student-login";
  if (profile.must_change_password) return "/change-password";
  return profile.role === "super_admin" ? "/admin" : "/app";
}

export async function signOut() {
  // Step 7.1: this phone stops getting this login's notifications (no call if push was off).
  await forgetPushOnLogout();
  // Step 6.2: phone copies of lists never outlive the login.
  clearVersionCache();
  forgetBranchOrgs();
  // Unread badge: the next login on this phone starts with a clean app icon.
  await clearIconBadge();
  // Step 8.5a: a student's session tag never outlives the login.
  clearSessionTag();
  await getSupabase()?.auth.signOut();
}

export function FullScreenLoader() {
  const { t } = useTranslation();
  return (
    <div className="bg-background flex min-h-dvh items-center justify-center" role="status">
      <Loader2
        className="text-muted-foreground size-6 animate-spin"
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="sr-only">{t("auth.loading")}</span>
    </div>
  );
}

/**
 * Client-side gate for /app and /admin. Data stays protected by RLS in the database;
 * this only routes people to the right screen.
 */
export function RequireRole({ allow, children }: { allow: AppRole[]; children: ReactNode }) {
  const navigate = useNavigate();
  const [ok, setOk] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabase();
    const check = async () => {
      try {
        const profile = await fetchMyProfile();
        if (cancelled) return;
        if (!profile) {
          await signOut();
          return void navigate({ to: "/login", replace: true });
        }
        const home = homeFor(profile);
        if (home === "/change-password" || !allow.includes(profile.role)) {
          return void navigate({ to: home, replace: true });
        }
        setOk(true);
      } catch {
        if (!cancelled) void navigate({ to: "/login", replace: true });
      }
    };
    void check();
    const sub = supabase?.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearVersionCache();
        forgetBranchOrgs();
        void navigate({ to: "/login", replace: true });
      }
    });
    return () => {
      cancelled = true;
      sub?.data.subscription.unsubscribe();
    };
  }, [allow, navigate]);

  return ok ? <>{children}</> : <FullScreenLoader />;
}
