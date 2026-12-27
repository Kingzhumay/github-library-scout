-- 27 Dec checks. Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/library_notes_activity.test.sql
-- Ends with "NOTES/ACTIVITY TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a0'),('00000000-0000-0000-0000-0000000000a1');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000a1','Org N','Neha','9000000031',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-0000000000a2','Org M','Mohan','9000000032',(select id from plans where name='Basic'), lp_today()+10);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000a0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000a1','owner','10000000-0000-0000-0000-0000000000a1',false);
insert into public.branches(id,org_id,name) values ('20000000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-0000000000a1','Main');
insert into public.students(id,branch_id,name) values ('30000000-0000-0000-0000-0000000000a1','20000000-0000-0000-0000-0000000000a1','Ravi');

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a0');
insert into public.library_notes(org_id,note,follow_up_on) values ('10000000-0000-0000-0000-0000000000a1','15 ko call karna', lp_today()+3);
select pg_temp.check((select count(*) = 1 from public.library_notes), 'super admin saves a note');
select pg_temp.check((select last_student_at is not null and last_payment_at is null
  from public.lp_library_activity() where org_id='10000000-0000-0000-0000-0000000000a1'), 'activity shows last student');
select pg_temp.check((select last_student_at is null from public.lp_library_activity()
  where org_id='10000000-0000-0000-0000-0000000000a2'), 'library with no students has null activity');
select pg_temp.check(pg_temp.fails($q$insert into public.library_notes(org_id,note) values ('10000000-0000-0000-0000-0000000000a2', repeat('x',301))$q$), 'note max 300 chars');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check((select count(*) = 0 from public.library_notes), 'owner cannot read notes');
select pg_temp.check(pg_temp.fails($q$insert into public.library_notes(org_id,note) values ('10000000-0000-0000-0000-0000000000a1','x')$q$), 'owner cannot write notes');
select pg_temp.check(pg_temp.fails($q$select * from public.lp_library_activity()$q$), 'owner cannot read activity');
reset role;
select 'NOTES/ACTIVITY TESTS PASSED';
rollback;
