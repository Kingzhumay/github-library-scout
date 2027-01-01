-- Step 8.6b checks (1 Jan 2027). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/spam_counters.test.sql
-- Ends with "SPAM COUNTERS TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- the migration runs twice without error
\i supabase/migrations/20270101120000_spam_counters.sql
\i supabase/migrations/20270101120000_spam_counters.sql

-- 91 owner A, 92 staff A, 93 owner B, 94 student A
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['91','92','93','94']) x;
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-000000000091','Org A','Asha','9000000091',(select id from plans where name='Pro'), lp_today()+10),
 ('10000000-0000-0000-0000-000000000093','Org B','Bharat','9000000093',(select id from plans where name='Basic'), lp_today()+10);
insert into public.branches(id,org_id,name) values
 ('20000000-0000-0000-0000-000000000091','10000000-0000-0000-0000-000000000091','A1'),
 ('20000000-0000-0000-0000-000000000092','10000000-0000-0000-0000-000000000091','A2'),
 ('20000000-0000-0000-0000-000000000093','10000000-0000-0000-0000-000000000093','B1');
insert into public.students(id,branch_id,name,phone) values
 ('30000000-0000-0000-0000-000000000094','20000000-0000-0000-0000-000000000091','S1','9333333333'),
 ('30000000-0000-0000-0000-000000000095','20000000-0000-0000-0000-000000000091','S2','9333333334');
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-000000000091','owner','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000092','staff','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000093','owner','10000000-0000-0000-0000-000000000093',false),
 ('00000000-0000-0000-0000-000000000094','student','10000000-0000-0000-0000-000000000091',false);
insert into public.student_logins(student_id,user_id)
 values ('30000000-0000-0000-0000-000000000094','00000000-0000-0000-0000-000000000094');

-- setting: default 20, 1..200, not null
select pg_temp.check((select booking_requests_per_day from public.branches where id = '20000000-0000-0000-0000-000000000091') = 20, 'default 20');
select pg_temp.check(pg_temp.err($q$update public.branches set booking_requests_per_day = 0 where id = '20000000-0000-0000-0000-000000000091'$q$) like '%check%', '0 refused');
select pg_temp.check(pg_temp.err($q$update public.branches set booking_requests_per_day = 201 where id = '20000000-0000-0000-0000-000000000091'$q$) like '%check%', '201 refused');
select pg_temp.check(pg_temp.err($q$update public.branches set booking_requests_per_day = null where id = '20000000-0000-0000-0000-000000000091'$q$) is not null, 'null refused');

-- owner A changes A1 to 3
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
set local role authenticated;
update public.branches set booking_requests_per_day = 3 where id = '20000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.check((select booking_requests_per_day from public.branches where id = '20000000-0000-0000-0000-000000000091') = 3, 'owner can change');
-- owner B / staff A / student A / anon cannot
select pg_temp.act_as('00000000-0000-0000-0000-000000000093');
set local role authenticated;
update public.branches set booking_requests_per_day = 50 where id = '20000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-000000000092');
set local role authenticated;
update public.branches set booking_requests_per_day = 50 where id = '20000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
set local role authenticated;
update public.branches set booking_requests_per_day = 50 where id = '20000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.act_as(null);
set local role anon;
select pg_temp.err($q$update public.branches set booking_requests_per_day = 50 where id = '20000000-0000-0000-0000-000000000091'$q$);
reset role;
select pg_temp.check((select booking_requests_per_day from public.branches where id = '20000000-0000-0000-0000-000000000091') = 3, 'only the owner changes it');

-- Worker: 3 requests ok, 4th refused, count stays 3, one row only
set local role service_role;
select pg_temp.check((select ok and used = 1 and day_limit = 3 from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), '1st ok');
select pg_temp.check((select ok and used = 2 from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), '2nd ok');
select pg_temp.check((select ok and used = 3 from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), '3rd ok');
select pg_temp.check((select not ok and used = 3 and day_limit = 3 from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), '4th refused');
select pg_temp.check((select not ok from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), '5th refused');
select pg_temp.check((select count(*) from branch_daily_booking_requests where branch_id = '20000000-0000-0000-0000-000000000091') = 1, 'one row per library per day');
select pg_temp.check((select count from branch_daily_booking_requests where branch_id = '20000000-0000-0000-0000-000000000091') = 3, 'count never passes the limit');
-- other library of the same owner + other owner: own counters (default 20)
select pg_temp.check((select ok and used = 1 and day_limit = 20 from lp_take_booking_request('20000000-0000-0000-0000-000000000092')), 'A2 separate');
select pg_temp.check((select ok and used = 1 from lp_take_booking_request('20000000-0000-0000-0000-000000000093')), 'B1 separate');
-- unknown branch
select pg_temp.check((select not ok and used = 0 and day_limit = 0 from lp_take_booking_request(gen_random_uuid())), 'unknown branch refused');
reset role;
-- owner raises the limit → next request ok again
update public.branches set booking_requests_per_day = 4 where id = '20000000-0000-0000-0000-000000000091';
set local role service_role;
select pg_temp.check((select ok and used = 4 from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), 'raised limit → ok');
reset role;
-- yesterday's row does not count today
update public.branch_daily_booking_requests set day = lp_today() - 1 where branch_id = '20000000-0000-0000-0000-000000000091';
set local role service_role;
select pg_temp.check((select ok and used = 1 from lp_take_booking_request('20000000-0000-0000-0000-000000000091')), 'new day → new count');
reset role;
-- deleted library → refused
update public.organizations set deleted_at = now() where id = '10000000-0000-0000-0000-000000000093';
set local role service_role;
select pg_temp.check((select not ok from lp_take_booking_request('20000000-0000-0000-0000-000000000093')), 'deleted library refused');
reset role;

-- fake attempts: one row per student per day, count goes up
set local role service_role;
select pg_temp.check(lp_bump_student_attempt('30000000-0000-0000-0000-000000000094') = 1, 'attempt 1');
select pg_temp.check(lp_bump_student_attempt('30000000-0000-0000-0000-000000000094') = 2, 'attempt 2');
select pg_temp.check(lp_bump_student_attempt('30000000-0000-0000-0000-000000000094') = 3, 'attempt 3');
select pg_temp.check(lp_bump_student_attempt('30000000-0000-0000-0000-000000000095') = 1, 'sibling separate');
select pg_temp.check((select count(*) from student_daily_attempts where student_id = '30000000-0000-0000-0000-000000000094') = 1, 'one row per student per day');
select pg_temp.check((select branch_id from student_daily_attempts where student_id = '30000000-0000-0000-0000-000000000094') = '20000000-0000-0000-0000-000000000091', 'row has the library');
select pg_temp.check(lp_bump_student_attempt(gen_random_uuid()) = 0, 'unknown student = 0, nothing saved');
reset role;
update public.students set deleted_at = now() where id = '30000000-0000-0000-0000-000000000095';
set local role service_role;
select pg_temp.check(lp_bump_student_attempt('30000000-0000-0000-0000-000000000095') = 0, 'recycle bin student not counted');
reset role;
select pg_temp.check((select count(*) from student_daily_attempts) = 2, 'only 2 rows total');

-- browsers: no read, no write, no function call (owner / staff / student / anon)
do $$ declare u text; r text; begin
  foreach u in array array['00000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000092','00000000-0000-0000-0000-000000000094',''] loop
    perform set_config('request.jwt.claim.sub', u, true);
    r := case when u = '' then 'anon' else 'authenticated' end;
    execute format('set local role %I', r);
    if pg_temp.err('select 1 from public.student_daily_attempts') is null then raise exception 'FAILED: % reads attempts', u; end if;
    if pg_temp.err('select 1 from public.branch_daily_booking_requests') is null then raise exception 'FAILED: % reads booking counts', u; end if;
    if pg_temp.err($q$insert into public.student_daily_attempts(student_id,branch_id) values ('30000000-0000-0000-0000-000000000094','20000000-0000-0000-0000-000000000091')$q$) is null then raise exception 'FAILED: % writes attempts', u; end if;
    if pg_temp.err($q$update public.branch_daily_booking_requests set count = 0$q$) is null then raise exception 'FAILED: % resets booking counts', u; end if;
    if pg_temp.err($q$select public.lp_take_booking_request('20000000-0000-0000-0000-000000000091')$q$) is null then raise exception 'FAILED: % calls take', u; end if;
    if pg_temp.err($q$select public.lp_bump_student_attempt('30000000-0000-0000-0000-000000000094')$q$) is null then raise exception 'FAILED: % calls bump', u; end if;
    reset role;
  end loop;
end $$;
select pg_temp.check((select count from branch_daily_booking_requests where branch_id = '20000000-0000-0000-0000-000000000091' and day = lp_today()) = 1, 'browsers changed nothing');

-- delete cascades: student / library gone → their counter rows go too
delete from public.students where id = '30000000-0000-0000-0000-000000000094';
select pg_temp.check((select count(*) from student_daily_attempts where student_id = '30000000-0000-0000-0000-000000000094') = 0, 'student delete cascades');
delete from public.branches where id = '20000000-0000-0000-0000-000000000092';
select pg_temp.check((select count(*) from branch_daily_booking_requests where branch_id = '20000000-0000-0000-0000-000000000092') = 0, 'branch delete cascades');

select 'SPAM COUNTERS TESTS PASSED';
rollback;
