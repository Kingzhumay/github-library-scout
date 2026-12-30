-- Step 6.4 (plan/SPEC-v5.md → Step 6): Supabase Realtime is no longer used.
-- The app now keeps screens fresh with the tiny version check (lp_library_versions, Step 6.1)
-- when a screen opens and when the app comes back. Realtime has a 200-connection limit on the
-- free plan, so we take our tables out of the realtime publication.
-- Safe to run again: only drops tables that are actually in the publication.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['organizations','payment_requests','plan_history','students','payments',
                           'bookings','expenses','announcements','waitlist']
  loop
    if exists (select 1 from pg_publication_tables
               where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
