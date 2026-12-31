-- Step 8.1a checks (31 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/student_logins.test.sql
-- Ends with "STUDENT LOGIN TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- the migration runs twice without error
\i supabase/migrations/20261231080000_student_logins.sql
\i supabase/migrations/20261231080000_student_logins.sql

select pg_temp.check(exists(select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
  where t.typname = 'app_role' and e.enumlabel = 'student'), 'app_role has student');
select pg_temp.check((select relrowsecurity from pg_class where oid = 'public.student_logins'::regclass), 'RLS on');
select pg_temp.check(not exists(select 1 from pg_policies where tablename = 'student_logins'), 'no policy (browser gets nothing)');

-- 81 owner A, 82 staff A, 83 owner B, 84 student 1 login, 85 student 2 login, 86 owner-role user (not a student)
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['81','82','83','84','85','86']) x;
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-000000000081','Org A','Asha','9000000081',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-000000000083','Org B','Bharat','9000000083',(select id from plans where name='Basic'), lp_today()+10);
insert into public.branches(id,org_id,name) values
 ('20000000-0000-0000-0000-000000000081','10000000-0000-0000-0000-000000000081','Main'),
 ('20000000-0000-0000-0000-000000000083','10000000-0000-0000-0000-000000000083','Main');
insert into public.students(id,branch_id,name,phone) values
 ('30000000-0000-0000-0000-000000000081','20000000-0000-0000-0000-000000000081','Ravi','9111111111'),
 ('30000000-0000-0000-0000-000000000082','20000000-0000-0000-0000-000000000081','Rani','9111111111'),
 ('30000000-0000-0000-0000-000000000083','20000000-0000-0000-0000-000000000083','Sonu','9222222222');
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-000000000081','owner','10000000-0000-0000-0000-000000000081',false),
 ('00000000-0000-0000-0000-000000000082','staff','10000000-0000-0000-0000-000000000081',false),
 ('00000000-0000-0000-0000-000000000083','owner','10000000-0000-0000-0000-000000000083',false),
 ('00000000-0000-0000-0000-000000000084','student','10000000-0000-0000-0000-000000000081',false),
 ('00000000-0000-0000-0000-000000000085','student','10000000-0000-0000-0000-000000000081',false),
 ('00000000-0000-0000-0000-000000000086','owner','10000000-0000-0000-0000-000000000081',false);
insert into public.staff_permissions(user_id,org_id,branch_ids,can_add_students) values
 ('00000000-0000-0000-0000-000000000082','10000000-0000-0000-0000-000000000081',array['20000000-0000-0000-0000-000000000081'::uuid],true);

-- service key (Worker) writes logins
set local role service_role;
select pg_temp.check(pg_temp.err($q$insert into public.student_logins(student_id,user_id,pin_check,pin_set_at) values
  ('30000000-0000-0000-0000-000000000081','00000000-0000-0000-0000-000000000084',repeat('a',64),now()),
  ('30000000-0000-0000-0000-000000000082','00000000-0000-0000-0000-000000000085',repeat('b',64),now()),
  ('30000000-0000-0000-0000-000000000083',null,null,null)$q$) is null, 'service key adds logins');
select pg_temp.check((select session_version = 0 and pin_fail_count = 0 and pin_locked_until is null
  from public.student_logins where student_id = '30000000-0000-0000-0000-000000000081'), 'defaults: version 0, no lock');
select pg_temp.check(pg_temp.err($q$update public.student_logins set session_version = session_version + 1, pin_fail_count = 5,
  pin_locked_until = now() + interval '5 min' where student_id = '30000000-0000-0000-0000-000000000081'$q$) is null, 'service key bumps version + sets lock');
select pg_temp.check(pg_temp.err($q$update public.student_logins set session_version = 0 where student_id = '30000000-0000-0000-0000-000000000081'$q$)
  like 'LP_SESSION_VERSION_DOWN%', 'session_version never goes down');
select pg_temp.check(pg_temp.err($q$insert into public.student_logins(student_id,user_id) values
  ('30000000-0000-0000-0000-000000000083','00000000-0000-0000-0000-000000000086')$q$) is not null, 'one login row per student');
select pg_temp.check(pg_temp.err($q$update public.student_logins set user_id = '00000000-0000-0000-0000-000000000084'
  where student_id = '30000000-0000-0000-0000-000000000083'$q$) is not null, 'one student per auth user');
select pg_temp.check(pg_temp.err($q$update public.student_logins set pin_check = '123456' where student_id = '30000000-0000-0000-0000-000000000083'$q$)
  is not null, 'pin_check must be a hash, never a 6-digit PIN');
select pg_temp.check(pg_temp.err($q$update public.student_logins set pin_fail_count = -1 where student_id = '30000000-0000-0000-0000-000000000083'$q$)
  is not null, 'fail count not negative');
select pg_temp.check(pg_temp.err($q$update public.student_logins set session_version = -1 where student_id = '30000000-0000-0000-0000-000000000083'$q$)
  is not null, 'session_version not negative');
select pg_temp.check((select updated_at >= created_at from public.student_logins where student_id = '30000000-0000-0000-0000-000000000081'), 'updated_at set');
reset role;

-- browser roles: nothing at all (owner, staff, student, anon)
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000081');
select pg_temp.check(pg_temp.err('select count(*) from public.student_logins') like 'permission denied%', 'owner cannot read');
select pg_temp.check(pg_temp.err($q$update public.student_logins set pin_locked_until = null$q$) like 'permission denied%', 'owner cannot clear lock directly');
select pg_temp.check(pg_temp.err($q$insert into public.student_logins(student_id) values ('30000000-0000-0000-0000-000000000083')$q$) like 'permission denied%', 'owner cannot insert');
select pg_temp.check(pg_temp.err($q$delete from public.student_logins$q$) like 'permission denied%', 'owner cannot delete');
select pg_temp.act_as('00000000-0000-0000-0000-000000000082');
select pg_temp.check(pg_temp.err('select count(*) from public.student_logins') like 'permission denied%', 'staff cannot read');
select pg_temp.act_as('00000000-0000-0000-0000-000000000084');
select pg_temp.check(pg_temp.err('select pin_check from public.student_logins') like 'permission denied%', 'student cannot read own hash');
select pg_temp.check(pg_temp.err($q$update public.student_logins set session_version = 99$q$) like 'permission denied%', 'student cannot change version');
reset role;
set local role anon;
select pg_temp.act_as(null);
select pg_temp.check(pg_temp.err('select count(*) from public.student_logins') like 'permission denied%', 'anon cannot read');
select pg_temp.check(pg_temp.err('select public.my_student_id()') like 'permission denied%', 'anon cannot call my_student_id');
reset role;

-- helpers
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000084');
select pg_temp.check(public.my_student_id() = '30000000-0000-0000-0000-000000000081', 'student 1 → own student id');
select pg_temp.check(public.is_student(), 'student 1 is_student');
select pg_temp.act_as('00000000-0000-0000-0000-000000000085');
select pg_temp.check(public.my_student_id() = '30000000-0000-0000-0000-000000000082', 'sibling (same phone) → own student id');
select pg_temp.act_as('00000000-0000-0000-0000-000000000081');
select pg_temp.check(public.my_student_id() is null and not public.is_student(), 'owner: no student id');
select pg_temp.act_as('00000000-0000-0000-0000-000000000082');
select pg_temp.check(public.my_student_id() is null and not public.is_student(), 'staff: no student id');
select pg_temp.act_as(null);
select pg_temp.check(public.my_student_id() is null and not public.is_student(), 'no login: null');
reset role;
-- a login row pointing at a non-student profile gives no student id
set local role service_role;
update public.student_logins set user_id = '00000000-0000-0000-0000-000000000086' where student_id = '30000000-0000-0000-0000-000000000083';
reset role;
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000086');
select pg_temp.check(public.my_student_id() is null, 'owner-role user linked by mistake still gets no student id');
reset role;

-- existing rules unchanged for the new role: a student is not a branch member and has no flags
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000084');
select pg_temp.check(not public.can_access_branch('20000000-0000-0000-0000-000000000081'), 'student has no branch access');
select pg_temp.check(not public.has_flag('can_add_students'), 'student has no staff flag');
-- 8.1b (student_rls) adds the student's own row; here: only their own, never the sibling's
select pg_temp.check((select count(*) from public.students) = (select count(*) from public.students where id = '30000000-0000-0000-0000-000000000081'), 'student reads only own students row (8.1b)');
select pg_temp.check((select count(*) from public.payments) = 0 and (select count(*) from public.bookings) = 0, 'student reads no bookings / payments (none of their own here)');
select pg_temp.check(pg_temp.err($q$update public.profiles set role = 'owner' where user_id = '00000000-0000-0000-0000-000000000084'$q$) like 'LP_PROFILE_LOCKED%', 'student cannot make self owner');
reset role;

-- student deleted → login row goes; auth user deleted → link cleared
delete from public.students where id = '30000000-0000-0000-0000-000000000082';
select pg_temp.check(not exists(select 1 from public.student_logins where student_id = '30000000-0000-0000-0000-000000000082'), 'student delete removes login row');
delete from auth.users where id = '00000000-0000-0000-0000-000000000084';
select pg_temp.check((select user_id is null from public.student_logins where student_id = '30000000-0000-0000-0000-000000000081'), 'auth user delete clears user_id');
select pg_temp.check((select session_version = 1 from public.student_logins where student_id = '30000000-0000-0000-0000-000000000081'), 'version kept after user delete');

-- students table itself is unchanged (no secret columns)
select pg_temp.check(not exists(select 1 from information_schema.columns where table_schema='public' and table_name='students'
  and column_name in ('pin_check','session_version','pin_locked_until')), 'no secret columns on students');

select 'STUDENT LOGIN TESTS PASSED';
rollback;
