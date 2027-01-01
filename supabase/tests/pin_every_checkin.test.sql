-- Step 8.5b checks (1 Jan 2027). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/pin_every_checkin.test.sql
-- Ends with "PIN EVERY CHECKIN TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- the migration runs twice without error
\i supabase/migrations/20270101100000_pin_every_checkin.sql
\i supabase/migrations/20270101100000_pin_every_checkin.sql

-- 81 owner A, 82 staff A, 83 owner B, 84 student A
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['81','82','83','84']) x;
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-000000000081','Org A','Asha','9000000081',(select id from plans where name='Pro'), lp_today()+10),
 ('10000000-0000-0000-0000-000000000083','Org B','Bharat','9000000083',(select id from plans where name='Basic'), lp_today()+10);
insert into public.branches(id,org_id,name) values
 ('20000000-0000-0000-0000-000000000081','10000000-0000-0000-0000-000000000081','A1'),
 ('20000000-0000-0000-0000-000000000083','10000000-0000-0000-0000-000000000083','B1');
insert into public.students(id,branch_id,name,phone) values
 ('30000000-0000-0000-0000-000000000084','20000000-0000-0000-0000-000000000081','S1','9222222222');
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-000000000081','owner','10000000-0000-0000-0000-000000000081',false),
 ('00000000-0000-0000-0000-000000000082','staff','10000000-0000-0000-0000-000000000081',false),
 ('00000000-0000-0000-0000-000000000083','owner','10000000-0000-0000-0000-000000000083',false),
 ('00000000-0000-0000-0000-000000000084','student','10000000-0000-0000-0000-000000000081',false);
insert into public.student_logins(student_id,user_id)
 values ('30000000-0000-0000-0000-000000000084','00000000-0000-0000-0000-000000000084');

select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081'), 'default on');
select pg_temp.check((select attnotnull from pg_attribute where attrelid = 'public.branches'::regclass and attname = 'pin_every_checkin'), 'not null');

-- owner A turns it off for A1
select pg_temp.act_as('00000000-0000-0000-0000-000000000081');
set local role authenticated;
update public.branches set pin_every_checkin = false where id = '20000000-0000-0000-0000-000000000081';
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081') = false, 'owner can turn off');
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081') is not null, 'owner reads it');
update public.branches set pin_every_checkin = true where id = '20000000-0000-0000-0000-000000000081';
-- owner B cannot touch A1
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-000000000083');
set local role authenticated;
update public.branches set pin_every_checkin = false where id = '20000000-0000-0000-0000-000000000081';
reset role;
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081'), 'other library owner cannot change');
-- staff of A cannot change it
select pg_temp.act_as('00000000-0000-0000-0000-000000000082');
set local role authenticated;
update public.branches set pin_every_checkin = false where id = '20000000-0000-0000-0000-000000000081';
reset role;
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081'), 'staff cannot change');
-- student cannot change it (and cannot read the branch row)
select pg_temp.act_as('00000000-0000-0000-0000-000000000084');
set local role authenticated;
update public.branches set pin_every_checkin = false where id = '20000000-0000-0000-0000-000000000081';
select pg_temp.check((select count(*) from public.branches) = 0, 'student sees no branch rows');
reset role;
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081'), 'student cannot change');
-- anon cannot change it
select pg_temp.act_as(null);
set local role anon;
select pg_temp.err($q$update public.branches set pin_every_checkin = false where id = '20000000-0000-0000-0000-000000000081'$q$);
reset role;
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000081'), 'anon cannot change');
-- the Worker (service key) reads it
set local role service_role;
select pg_temp.check((select pin_every_checkin from public.branches where id = '20000000-0000-0000-0000-000000000083'), 'Worker reads it');
reset role;

select 'PIN EVERY CHECKIN TESTS PASSED';
rollback;
