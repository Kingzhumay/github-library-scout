-- Step 13C-3 checks. Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/library_delete.test.sql
-- Ends with "LIBRARY DELETE TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

insert into auth.users(id) values
 ('00000000-0000-0000-0000-0000000000c0'), ('00000000-0000-0000-0000-0000000000c1'),
 ('00000000-0000-0000-0000-0000000000c2');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000c0','Org C','Ravi','9000000009',(select id from plans where name='Pro'), lp_today()+30);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000c0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000c1','owner','10000000-0000-0000-0000-0000000000c0',false),
 ('00000000-0000-0000-0000-0000000000c2','staff','10000000-0000-0000-0000-0000000000c0',false);
insert into public.staff_permissions(user_id,org_id,branch_ids) values
 ('00000000-0000-0000-0000-0000000000c2','10000000-0000-0000-0000-0000000000c0','{20000000-0000-0000-0000-0000000000c0}');
insert into public.branches(id,org_id,name,general_seats) values
 ('20000000-0000-0000-0000-0000000000c0','10000000-0000-0000-0000-0000000000c0','C Main',2);
insert into public.seats(id,branch_id,seat_no) values
 ('30000000-0000-0000-0000-0000000000c0','20000000-0000-0000-0000-0000000000c0','S1');
insert into public.students(id,branch_id,name) values
 ('40000000-0000-0000-0000-0000000000c0','20000000-0000-0000-0000-0000000000c0','Aman');
insert into public.bookings(id,branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date,fee) values
 ('50000000-0000-0000-0000-0000000000c0','20000000-0000-0000-0000-0000000000c0','40000000-0000-0000-0000-0000000000c0',
  '30000000-0000-0000-0000-0000000000c0','regular',1,lp_today(),lp_today()+30,500);
insert into public.booking_freezes(booking_id,from_date,to_date) values
 ('50000000-0000-0000-0000-0000000000c0',lp_today()+1,lp_today()+3);
insert into public.payments(branch_id,student_id,booking_id,amount,mode) values
 ('20000000-0000-0000-0000-0000000000c0','40000000-0000-0000-0000-0000000000c0','50000000-0000-0000-0000-0000000000c0',200,'cash');
insert into public.plan_history(org_id,type,days,amount,mode,start_date,end_date) values
 ('10000000-0000-0000-0000-0000000000c0','paid',30,799,'upi',lp_today(),lp_today()+30);

select pg_temp.check(public.org_writable('10000000-0000-0000-0000-0000000000c0'), 'active library is writable');

-- Soft delete → locked for owner, readable, restore unlocks.
update public.organizations set deleted_at = now() where id = '10000000-0000-0000-0000-0000000000c0';
select pg_temp.check(not public.org_writable('10000000-0000-0000-0000-0000000000c0'), 'deleted library is locked');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select pg_temp.check((select count(*) from public.students) = 1, 'owner can still read (app shows deleted screen)');
update public.students set name = 'X' where id = '40000000-0000-0000-0000-0000000000c0';
select pg_temp.check((select name from public.students where id = '40000000-0000-0000-0000-0000000000c0') = 'Aman',
                     'owner cannot write while deleted');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c0');
update public.organizations set deleted_at = null where id = '10000000-0000-0000-0000-0000000000c0';
select pg_temp.check((select deleted_at is null from public.organizations where id = '10000000-0000-0000-0000-0000000000c0'),
                     'super admin can restore');
reset role;
select pg_temp.act_as(null);
select pg_temp.check(public.org_writable('10000000-0000-0000-0000-0000000000c0'), 'restored library is writable again');

-- Delete forever, same order as deleteLibraryForever (service role = bypasses RLS).
update public.organizations set deleted_at = now() - interval '31 days' where id = '10000000-0000-0000-0000-0000000000c0';
delete from public.bookings where branch_id in (select id from public.branches where org_id = '10000000-0000-0000-0000-0000000000c0');
delete from public.organizations where id = '10000000-0000-0000-0000-0000000000c0';
select pg_temp.check((select count(*) from public.branches where org_id = '10000000-0000-0000-0000-0000000000c0') = 0, 'branches gone');
select pg_temp.check((select count(*) from public.students where id = '40000000-0000-0000-0000-0000000000c0') = 0, 'students gone');
select pg_temp.check((select count(*) from public.payments where branch_id = '20000000-0000-0000-0000-0000000000c0') = 0, 'payments gone');
select pg_temp.check((select count(*) from public.plan_history where org_id = '10000000-0000-0000-0000-0000000000c0') = 0, 'income entries gone');
select pg_temp.check((select count(*) from public.profiles where org_id = '10000000-0000-0000-0000-0000000000c0') = 0, 'profiles gone');
select pg_temp.check((select count(*) from public.staff_permissions where org_id = '10000000-0000-0000-0000-0000000000c0') = 0, 'staff perms gone');
select pg_temp.check((select count(*) from public.profiles where user_id = '00000000-0000-0000-0000-0000000000c0') = 1, 'super admin untouched');

select 'LIBRARY DELETE TESTS PASSED' as result;
rollback;
