-- Step 7.5 checks (31 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/usage_alert_input.test.sql
-- Ends with "USAGE ALERT INPUT TESTS PASSED". Everything is rolled back.

begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;

-- the migration runs twice without error
\i supabase/migrations/20261231060000_usage_alert_input.sql
\i supabase/migrations/20261231060000_usage_alert_input.sql

-- f1 Super Admin (2 phones), f2 owner (1 phone), f3 Super Admin without phone
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000f2'), ('00000000-0000-0000-0000-0000000000f3');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000f2','Org F','Farah','9000000091',(select id from plans where name='Basic'), lp_today()+10);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000f1','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000f2','owner','10000000-0000-0000-0000-0000000000f2',false),
 ('00000000-0000-0000-0000-0000000000f3','super_admin',null,false);
insert into public.push_subscriptions(user_id, device_id, endpoint, p256dh, auth) values
 ('00000000-0000-0000-0000-0000000000f1','sadev0001','https://push.example/sa1', repeat('P',87), repeat('a',22)),
 ('00000000-0000-0000-0000-0000000000f1','sadev0002','https://push.example/sa2', repeat('Q',87), repeat('b',22)),
 ('00000000-0000-0000-0000-0000000000f2','owdev0001','https://push.example/ow1', repeat('R',87), repeat('c',22));

-- browser roles can't call it (only the Worker's service key)
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000f1', true);
select pg_temp.check(pg_temp.err('select public.lp_usage_alert_input()') like 'permission denied%', 'super admin login (browser) is denied');
reset role;
set local role anon;
select pg_temp.check(pg_temp.err('select public.lp_usage_alert_input()') like 'permission denied%', 'anon is denied');
reset role;

-- service key: db size + only the Super Admin's phones, with push keys
set local role service_role;
create temp table got as select public.lp_usage_alert_input() as j;
reset role;
select pg_temp.check((select (j->>'db_bytes')::bigint > 0 from got), 'db_bytes > 0');
select pg_temp.check((select jsonb_array_length(j->'targets') = 2 from got), 'two Super Admin phones');
select pg_temp.check((select bool_and(t->>'endpoint' like 'https://push.example/sa%') from got, jsonb_array_elements(j->'targets') t), 'owner phone not included');
select pg_temp.check((select bool_and(t ? 'id' and length(t->>'p256dh') = 87 and length(t->>'auth') = 22) from got, jsonb_array_elements(j->'targets') t), 'each target has id + keys');

-- no Super Admin phones → empty list, not null
delete from public.push_subscriptions where user_id = '00000000-0000-0000-0000-0000000000f1';
set local role service_role;
select pg_temp.check(jsonb_array_length(public.lp_usage_alert_input()->'targets') = 0, 'empty list when no phones');
reset role;

-- max 20 phones
insert into public.push_subscriptions(user_id, device_id, endpoint, p256dh, auth)
  select '00000000-0000-0000-0000-0000000000f3', 'many' || lpad(g::text,6,'0'), 'https://push.example/m' || g, repeat('P',87), repeat('a',22) from generate_series(1,25) g;
set local role service_role;
select pg_temp.check(jsonb_array_length(public.lp_usage_alert_input()->'targets') = 20, 'capped at 20 phones');
reset role;

select 'USAGE ALERT INPUT TESTS PASSED';
rollback;
