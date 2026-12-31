-- Step 7.5 (31 Dec 2026): Super Admin daily usage-alert push (cron 08:00 IST).
-- One read for the cron: database size + the Super Admin's push phones. Worker (service key) only.
-- Idempotent: safe to run again. After running: NOTIFY pgrst, 'reload schema';
-- Until this runs, the cron still checks the Supabase / Cloudflare meters but cannot find the
-- Super Admin's phones, so it sends nothing (log: "usage-alert: database update needed").

create or replace function public.lp_usage_alert_input() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'targets', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'endpoint', t.endpoint, 'p256dh', t.p256dh, 'auth', t.auth))
      from (
        select s.id, s.endpoint, s.p256dh, s.auth
        from public.push_subscriptions s
        join public.profiles p on p.user_id = s.user_id
        where p.role = 'super_admin'
        order by s.updated_at desc
        limit 20
      ) t), '[]'::jsonb));
$$;

revoke all on function public.lp_usage_alert_input() from public, anon, authenticated;
grant execute on function public.lp_usage_alert_input() to service_role;

notify pgrst, 'reload schema';
