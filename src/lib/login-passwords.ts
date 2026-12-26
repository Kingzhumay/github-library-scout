import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Remembers the last password the Super Admin or an owner gave a login, so the
 * Super Admin can see it later (table `login_passwords`, Super Admin-only RLS).
 * Server-side only, with the service-role client. Best effort: if the migration
 * isn't run yet the login still works, it just isn't remembered.
 */
export async function rememberPassword(
  admin: SupabaseClient,
  userId: string,
  password: string,
  setBy: string | null,
): Promise<void> {
  try {
    const { error } = await admin
      .from("login_passwords")
      .upsert({ user_id: userId, password, set_by: setBy, set_at: new Date().toISOString() });
    if (error) console.warn("login_passwords not saved", error.message);
  } catch (err) {
    console.warn("login_passwords not saved", err);
  }
}
