-- Step 7.1 checks (30 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/push_subscriptions.test.sql
-- Ends with "PUSH SUBSCRIPTION TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

\i supabase/migrations/20261230230000_push_subscriptions.sql
\i supabase/migrations/20261230230000_push_subscriptions.sql

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000007a1'),
  ('00000000-0000-0000-0000-0000000007a2');

-- valid-looking values: p256dh = 87 chars, auth = 22 chars
create or replace function pg_temp.save(dev text, ep text) returns text language plpgsql as $$
begin return pg_temp.err(format('select public.lp_save_push_subscription(%L,%L,%L,%L)', dev, ep,
  'B' || repeat('a', 86), repeat('k', 22))); end $$;

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000007a1');
select pg_temp.check(pg_temp.save('phoneA-0001', 'https://fcm.googleapis.com/fcm/send/1') is null, 'owner saves phone A');
select pg_temp.check(pg_temp.save('phoneA-0001', 'https://fcm.googleapis.com/fcm/send/1b') is null, 'same phone again = update');
select pg_temp.check((select count(*) from public.push_subscriptions) = 1, 'still one row for phone A');
select pg_temp.check((select endpoint from public.push_subscriptions) like '%/1b', 'endpoint updated');
select pg_temp.check(pg_temp.save('bad device!', 'https://x.example/1') like '%bad push subscription%', 'bad device id refused');
select pg_temp.check(pg_temp.save('phoneA-0002', 'http://x.example/1') like '%bad push subscription%', 'non-https endpoint refused');
select pg_temp.check(pg_temp.err($q$insert into public.push_subscriptions(user_id,device_id,endpoint,p256dh,auth) values (auth.uid(),'zzzzzzzz','https://x.example/z','B'||repeat('a',86),repeat('k',22))$q$) like '%permission denied%', 'no direct insert');
select pg_temp.check(pg_temp.err($q$update public.push_subscriptions set endpoint='https://evil.example/1'$q$) like '%permission denied%', 'no direct update');

-- max 5 phones per login
select pg_temp.save('phone-' || i || '-xxxx', 'https://fcm.googleapis.com/fcm/send/m' || i) from generate_series(1, 6) i;
select pg_temp.check((select count(*) from public.push_subscriptions) = 5, 'max 5 phones per login');
select pg_temp.check(not exists (select 1 from public.push_subscriptions where device_id = 'phoneA-0001'), 'oldest phone dropped');

-- another login: sees nothing of the first, and the same browser moves to it
select pg_temp.act_as('00000000-0000-0000-0000-0000000007a2');
select pg_temp.check((select count(*) from public.push_subscriptions) = 0, 'other login sees no rows');
select pg_temp.check(pg_temp.err($q$delete from public.push_subscriptions$q$) is null, 'delete runs');
select pg_temp.act_as('00000000-0000-0000-0000-0000000007a1');
select pg_temp.check((select count(*) from public.push_subscriptions) = 5, 'other login could not delete mine');
select pg_temp.act_as('00000000-0000-0000-0000-0000000007a2');
select pg_temp.check(pg_temp.save('staffphone1', 'https://fcm.googleapis.com/fcm/send/m6') is null, 'staff logs in on the same browser');
select pg_temp.check((select count(*) from public.push_subscriptions) = 1, 'staff has the browser');
select pg_temp.act_as('00000000-0000-0000-0000-0000000007a1');
select pg_temp.check((select count(*) from public.push_subscriptions) = 4, 'owner no longer gets pushes on that browser');
select pg_temp.check(pg_temp.err($q$delete from public.push_subscriptions where device_id = 'phone-5-xxxx'$q$) is null, 'owner turns off one phone');
select pg_temp.check((select count(*) from public.push_subscriptions) = 3, 'own delete works');

reset role;
set local role anon;
select pg_temp.check(pg_temp.err($q$select count(*) from public.push_subscriptions$q$) like '%permission denied%', 'anon cannot read');
select pg_temp.check(pg_temp.err($q$select public.lp_save_push_subscription('phoneX-01','https://x.example/a','B'||repeat('a',86),repeat('k',22))$q$) like '%permission denied%', 'anon cannot save');
reset role;

select pg_temp.check((select count(*) from public.push_subscriptions) = 4, 'service role sees all rows (cron, Step 7.2)');

select 'PUSH SUBSCRIPTION TESTS PASSED';
rollback;
