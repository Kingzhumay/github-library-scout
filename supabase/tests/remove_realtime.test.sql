-- Step 6.4 checks (30 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/remove_realtime.test.sql
-- Ends with "REMOVE REALTIME TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.live_count() returns int language sql as $$
  select count(*)::int from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public'
    and tablename in ('organizations','payment_requests','plan_history','students','payments',
                      'bookings','expenses','announcements','waitlist') $$;

-- Put our 9 tables back in the realtime publication (as the 27 Dec migrations did).
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['organizations','payment_requests','plan_history','students','payments',
                           'bookings','expenses','announcements','waitlist']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
select pg_temp.check(pg_temp.live_count() = 9, 'setup: 9 tables in realtime');

\i supabase/migrations/20261230120000_remove_realtime.sql
select pg_temp.check(pg_temp.live_count() = 0, 'all 9 tables removed from realtime');
select pg_temp.check(exists (select 1 from pg_publication where pubname = 'supabase_realtime'),
  'publication itself is kept (Supabase owns it)');

\i supabase/migrations/20261230120000_remove_realtime.sql
select pg_temp.check(pg_temp.live_count() = 0, 'running again is safe');

-- Version counters keep working without Realtime.
select pg_temp.check(to_regprocedure('public.lp_library_versions(uuid)') is not null,
  'lp_library_versions still there');

select 'REMOVE REALTIME TESTS PASSED';
rollback;
