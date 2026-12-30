-- Step 6.1 checks (29 Dec 2026). Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/library_versions.test.sql
-- Ends with "LIBRARY VERSION TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;
-- version of one list, read as the table owner (no RLS)
create or replace function pg_temp.v(o uuid, t text) returns bigint language sql as $$
  select coalesce((select version from public.library_versions where org_id = o and table_name = t), 0) $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000c0'),('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000c2');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000c1','Org A','Asha','9000000061',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-0000000000c2','Org B','Bharat','9000000062',(select id from plans where name='Basic'), lp_today()+10);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000c0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000c1','owner','10000000-0000-0000-0000-0000000000c1',false),
 ('00000000-0000-0000-0000-0000000000c2','owner','10000000-0000-0000-0000-0000000000c2',false);
insert into public.branches(id,org_id,name,general_seats) values
 ('20000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1','A Main',5),
 ('20000000-0000-0000-0000-0000000000c2','10000000-0000-0000-0000-0000000000c2','B Main',0);

-- shifts / seats bump their own lists
insert into public.shifts(branch_id,name,start_time,end_time,bit) values ('20000000-0000-0000-0000-0000000000c1','Morning','06:00','12:00',1);
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','shifts') = 1, 'shift insert bumps shifts');
insert into public.seats(branch_id,seat_no) select '20000000-0000-0000-0000-0000000000c1', g::text from generate_series(1,20) g;
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','seats') = 1, '20 seats in one statement = +1 only');

-- students: insert / update / delete, other library untouched
insert into public.students(id,branch_id,name) values
 ('30000000-0000-0000-0000-0000000000c1','20000000-0000-0000-0000-0000000000c1','Ravi'),
 ('30000000-0000-0000-0000-0000000000c2','20000000-0000-0000-0000-0000000000c1','Sita');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','students') = 1, 'two students in one insert = 1');
update public.students set phone = '9999999999' where branch_id = '20000000-0000-0000-0000-0000000000c1';
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','students') = 2, 'update bumps');
update public.students set phone = 'x' where id = '30000000-0000-0000-0000-000000000999';
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','students') = 2, 'update of 0 rows does not bump');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c2','students') = 0, 'other library stays 0');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','bookings') = 0, 'other lists stay 0');

-- moving a row to another library bumps both
insert into public.students(id,branch_id,name) values ('30000000-0000-0000-0000-0000000000c3','20000000-0000-0000-0000-0000000000c1','Mover');
update public.students set branch_id = '20000000-0000-0000-0000-0000000000c2' where id = '30000000-0000-0000-0000-0000000000c3';
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','students') = 4
  and pg_temp.v('10000000-0000-0000-0000-0000000000c2','students') = 1, 'move bumps old and new library');
delete from public.students where id = '30000000-0000-0000-0000-0000000000c3';
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c2','students') = 2, 'delete bumps');

-- bookings, freezes (they change end_date), payments, refunds (→ payments)
insert into public.bookings(id,branch_id,student_id,kind,slot_mask,start_date,end_date,fee) values
 ('40000000-0000-0000-0000-0000000000c1','20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1','general',1,lp_today(),lp_today()+29,500);
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','bookings') = 1, 'booking insert bumps bookings');
insert into public.booking_freezes(booking_id,from_date,to_date,days) values ('40000000-0000-0000-0000-0000000000c1',lp_today()+1,lp_today()+3,3);
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','bookings') >= 2, 'freeze bumps bookings (end date moves)');
insert into public.payments(branch_id,student_id,booking_id,amount,mode) values
 ('20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1','40000000-0000-0000-0000-0000000000c1',500,'cash');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','payments') = 1, 'payment bumps payments');
insert into public.refunds(branch_id,student_id,amount) values ('20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100);
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','payments') = 2, 'refund bumps payments');
insert into public.expenses(branch_id,category,amount,mode) values ('20000000-0000-0000-0000-0000000000c1','Rent',1000,'upi');
insert into public.waitlist(branch_id,name) values ('20000000-0000-0000-0000-0000000000c1','Wait');
insert into public.fee_plans(branch_id,name,kind,months,price) values ('20000000-0000-0000-0000-0000000000c1','1 month','monthly',1,500);
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','expenses') = 1
  and pg_temp.v('10000000-0000-0000-0000-0000000000c1','waitlist') = 1
  and pg_temp.v('10000000-0000-0000-0000-0000000000c1','fee_plans') = 1, 'expenses, waitlist, fee_plans bump');

-- owner writes through RLS still bump (trigger is security definer)
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
insert into public.students(branch_id,name) values ('20000000-0000-0000-0000-0000000000c1','Owner add');
reset role;
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000c1','students') = 5, 'owner insert via RLS bumps');

-- reading: owner sees only own library, cannot write, RPC gives all 8 lists
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select pg_temp.check((select count(*) > 0 and bool_and(org_id = '10000000-0000-0000-0000-0000000000c1') from public.library_versions), 'owner reads only own rows');
select pg_temp.check(pg_temp.fails($q$insert into public.library_versions(org_id,table_name,version) values ('10000000-0000-0000-0000-0000000000c1','students',0)$q$), 'owner cannot insert');
select pg_temp.check(pg_temp.fails($q$update public.library_versions set version = 0$q$), 'owner cannot reset versions');
select pg_temp.check(pg_temp.fails($q$delete from public.library_versions$q$), 'owner cannot delete versions');
select pg_temp.check(pg_temp.fails($q$select public.lp_bump_versions('students', array['20000000-0000-0000-0000-0000000000c1'::uuid])$q$), 'owner cannot call bump directly');
select pg_temp.check((select (public.lp_library_versions())->>'students' = '5'), 'RPC: own students version');
select pg_temp.check((select (select count(*) from jsonb_object_keys(public.lp_library_versions())) >= 8
  and public.lp_library_versions() ?& array['students','bookings','payments','seats','shifts','fee_plans','expenses','waitlist']), 'RPC returns the 8 lists (7.4a adds announcements = 9)');
select pg_temp.check((select (public.lp_library_versions())->>'waitlist' = '1'), 'RPC: waitlist');
select pg_temp.check(pg_temp.fails($q$select public.lp_library_versions('10000000-0000-0000-0000-0000000000c2')$q$), 'owner cannot read other library');

-- other owner: zeros where nothing changed
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');
select pg_temp.check((select (public.lp_library_versions())->>'bookings' = '0'), 'missing row = 0');
select pg_temp.check((select (public.lp_library_versions())->>'students' = '2'), 'library B students');

-- super admin: any library; signed out: refused
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c0');
select pg_temp.check((select (public.lp_library_versions('10000000-0000-0000-0000-0000000000c1'))->>'payments' = '2'), 'super admin reads any library');
select pg_temp.check(pg_temp.fails($q$select public.lp_library_versions()$q$), 'super admin without org id refused');
select pg_temp.act_as(null);
select pg_temp.check(pg_temp.fails($q$select public.lp_library_versions('10000000-0000-0000-0000-0000000000c1')$q$), 'signed out refused');
reset role;
set local role anon;
select pg_temp.check(pg_temp.fails($q$select public.lp_library_versions('10000000-0000-0000-0000-0000000000c1')$q$), 'anon cannot call');
reset role;

-- deleting a library forever still works, its versions go with it
delete from public.organizations where id = '10000000-0000-0000-0000-0000000000c1';
select pg_temp.check((select count(*) = 0 from public.library_versions where org_id = '10000000-0000-0000-0000-0000000000c1'), 'delete library removes its versions');

select 'LIBRARY VERSION TESTS PASSED';
rollback;
