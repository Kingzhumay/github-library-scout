-- Step 8.8a checks (1 Jan 2027). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/suspend_services.test.sql
-- Ends with "SUSPEND SERVICES TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;
-- true when the statement ran and changed at least one row (RLS hides = 0 rows = false)
create or replace function pg_temp.ok(q text) returns boolean language plpgsql as $$
declare n int; begin begin execute q; get diagnostics n = row_count; exception when others then return false; end; return n > 0; end $$;

-- the migration runs twice without error
\i supabase/migrations/20270101140000_suspend_services.sql
\i supabase/migrations/20270101140000_suspend_services.sql

-- 91 owner A, 92 staff A (students + fees + expenses rights), 93 owner B, 94 student A
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['91','92','93','94']) x;
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry,suspended) values
 ('10000000-0000-0000-0000-000000000091','Org A','Asha','9000000091',(select id from plans where name='Pro'), lp_today()+10, true),
 ('10000000-0000-0000-0000-000000000093','Org B','Bharat','9000000093',(select id from plans where name='Pro'), lp_today()+10, false);
insert into public.branches(id,org_id,name) values
 ('20000000-0000-0000-0000-000000000091','10000000-0000-0000-0000-000000000091','A1'),
 ('20000000-0000-0000-0000-000000000093','10000000-0000-0000-0000-000000000093','B1');
insert into public.students(id,branch_id,name,phone) values
 ('30000000-0000-0000-0000-000000000091','20000000-0000-0000-0000-000000000091','S1','9333333331'),
 ('30000000-0000-0000-0000-000000000093','20000000-0000-0000-0000-000000000093','S3','9333333333');
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-000000000091','owner','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000092','staff','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000093','owner','10000000-0000-0000-0000-000000000093',false),
 ('00000000-0000-0000-0000-000000000094','student','10000000-0000-0000-0000-000000000091',false);
insert into public.staff_permissions(user_id,org_id,branch_ids,can_add_students,can_collect_fees,can_view_expenses) values
 ('00000000-0000-0000-0000-000000000092','10000000-0000-0000-0000-000000000091',array['20000000-0000-0000-0000-000000000091'::uuid],true,true,true);

select pg_temp.check((select suspend_keep_on = '{}' from public.organizations where id = '10000000-0000-0000-0000-000000000091'), 'default = nothing kept on');
select pg_temp.check(pg_temp.err($q$update public.organizations set suspend_keep_on = '{wifi}' where id = '10000000-0000-0000-0000-000000000091'$q$) is not null, 'unknown service rejected');
select pg_temp.check(not public.org_service_on('10000000-0000-0000-0000-000000000091','fees'), 'suspended + empty list = fees off');
select pg_temp.check(public.org_service_on('10000000-0000-0000-0000-000000000093','fees'), 'live library = fees on');
select pg_temp.check(not public.org_service_on('10000000-0000-0000-0000-000000000099','fees'), 'unknown library = off');

-- suspended, nothing kept on: owner A writes nothing (same as before 8.8a)
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
set local role authenticated;
select pg_temp.check(not pg_temp.ok($q$insert into public.payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000091',500,'cash')$q$), 'empty list: payment blocked');
select pg_temp.check(not pg_temp.ok($q$update public.students set name = 'S1x' where id = '30000000-0000-0000-0000-000000000091'$q$), 'empty list: student edit blocked');
reset role;

-- Super Admin keeps fees + students on
update public.organizations set suspend_keep_on = '{fees,students}' where id = '10000000-0000-0000-0000-000000000091';
select pg_temp.check(not public.org_writable('10000000-0000-0000-0000-000000000091'), 'org_writable unchanged (still locked)');

select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
set local role authenticated;
select pg_temp.check(pg_temp.ok($q$insert into public.payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000091',500,'cash')$q$), 'fees on: owner collects fee');
select pg_temp.check(pg_temp.ok($q$update public.payments set amount = 600 where branch_id = '20000000-0000-0000-0000-000000000091'$q$), 'fees on: owner edits fee');
select pg_temp.check(pg_temp.ok($q$update public.students set name = 'S1x' where id = '30000000-0000-0000-0000-000000000091'$q$), 'students on: owner edits student');
select pg_temp.check(pg_temp.ok($q$insert into public.students(branch_id,name) values ('20000000-0000-0000-0000-000000000091','New')$q$), 'students on: owner adds student');
select pg_temp.check(not pg_temp.ok($q$insert into public.expenses(branch_id,category,amount,mode) values ('20000000-0000-0000-0000-000000000091','rent',100,'cash')$q$), 'expenses off: blocked');
select pg_temp.check(not pg_temp.ok($q$insert into public.seats(branch_id,seat_no) values ('20000000-0000-0000-0000-000000000091','A9')$q$), 'setup off: seat blocked');
select pg_temp.check(not pg_temp.ok($q$update public.branches set name = 'A1x' where id = '20000000-0000-0000-0000-000000000091'$q$), 'setup off: settings blocked');
select pg_temp.check(not pg_temp.ok($q$insert into public.library_announcements(org_id,title,message,source,created_by) values ('10000000-0000-0000-0000-000000000091','t','m','owner','00000000-0000-0000-0000-000000000091')$q$), 'announcements off: blocked');
select pg_temp.check(pg_temp.err($q$select public.lp_setup_full_half_shifts('20000000-0000-0000-0000-000000000091','Morning','08:00','14:00','Evening','14:00','20:00')$q$) like '%LP_LOCKED%', 'setup off: shift RPC locked');
-- owner cannot change the list himself
update public.organizations set suspend_keep_on = '{fees,students,setup,expenses,announcements,student_app}' where id = '10000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.check((select suspend_keep_on = '{fees,students}' from public.organizations where id = '10000000-0000-0000-0000-000000000091'), 'owner cannot change the list');

-- staff A: same services as owner (with own rights)
select pg_temp.act_as('00000000-0000-0000-0000-000000000092');
set local role authenticated;
select pg_temp.check(pg_temp.ok($q$insert into public.payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000091',200,'upi')$q$), 'staff: fees on');
select pg_temp.check(not pg_temp.ok($q$insert into public.expenses(branch_id,category,amount,mode) values ('20000000-0000-0000-0000-000000000091','rent',100,'cash')$q$), 'staff: expenses off');
update public.organizations set suspend_keep_on = '{fees,students,expenses}' where id = '10000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.check((select suspend_keep_on = '{fees,students}' from public.organizations where id = '10000000-0000-0000-0000-000000000091'), 'staff cannot change the list');

-- student A: cannot read or change the list, cannot write fees
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
set local role authenticated;
select pg_temp.check((select count(*) from public.organizations) = 0, 'student sees no organizations row');
select pg_temp.check(not pg_temp.ok($q$insert into public.payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000091',1,'cash')$q$), 'student cannot add payment');
reset role;

-- setup + expenses + announcements on
update public.organizations set suspend_keep_on = '{setup,expenses,announcements}' where id = '10000000-0000-0000-0000-000000000091';
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
set local role authenticated;
select pg_temp.check(pg_temp.ok($q$insert into public.seats(branch_id,seat_no) values ('20000000-0000-0000-0000-000000000091','A9')$q$), 'setup on: seat added');
select pg_temp.check(pg_temp.ok($q$update public.branches set name = 'A1x' where id = '20000000-0000-0000-0000-000000000091'$q$), 'setup on: settings saved');
select pg_temp.check(pg_temp.err($q$select public.lp_setup_full_half_shifts('20000000-0000-0000-0000-000000000091','Morning','08:00','14:00','Evening','14:00','20:00')$q$) is null, 'setup on: shift RPC runs');
select pg_temp.check(pg_temp.ok($q$insert into public.expenses(branch_id,category,amount,mode) values ('20000000-0000-0000-0000-000000000091','rent',100,'cash')$q$), 'expenses on');
select pg_temp.check(pg_temp.ok($q$insert into public.library_announcements(org_id,title,message,source,created_by) values ('10000000-0000-0000-0000-000000000091','t','m','owner','00000000-0000-0000-0000-000000000091')$q$), 'announcements on');
select pg_temp.check(not pg_temp.ok($q$insert into public.payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000091',500,'cash')$q$), 'fees now off');
select pg_temp.check(not pg_temp.ok($q$update public.students set name = 'S1y' where id = '30000000-0000-0000-0000-000000000091'$q$), 'students now off');
reset role;

-- plan expiry and delete still lock everything, whatever is kept on
update public.organizations set suspend_keep_on = '{fees,students,setup,expenses,announcements,student_app}', plan_expiry = lp_today()-1 where id = '10000000-0000-0000-0000-000000000091';
select pg_temp.check(not public.org_service_on('10000000-0000-0000-0000-000000000091','fees'), 'expired: fees off');
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
set local role authenticated;
select pg_temp.check(not pg_temp.ok($q$insert into public.payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000091',500,'cash')$q$), 'expired: payment blocked');
reset role;
update public.organizations set plan_expiry = lp_today()+10, deleted_at = now() where id = '10000000-0000-0000-0000-000000000091';
select pg_temp.check(not public.org_service_on('10000000-0000-0000-0000-000000000091','students'), 'deleted: students off');
update public.organizations set deleted_at = null, suspended = false, suspend_keep_on = '{}' where id = '10000000-0000-0000-0000-000000000091';
select pg_temp.check(public.org_service_on('10000000-0000-0000-0000-000000000091','expenses'), 'activated: everything on again');

-- owner B (live) unaffected, cannot touch A
select pg_temp.act_as('00000000-0000-0000-0000-000000000093');
set local role authenticated;
select pg_temp.check(pg_temp.ok($q$insert into public.expenses(branch_id,category,amount,mode) values ('20000000-0000-0000-0000-000000000093','rent',100,'cash')$q$), 'live library B writes');
select pg_temp.check(not pg_temp.ok($q$insert into public.expenses(branch_id,category,amount,mode) values ('20000000-0000-0000-0000-000000000091','rent',100,'cash')$q$), 'B cannot write into A');
reset role;

-- anon cannot call the helpers; the Worker can
select pg_temp.act_as(null);
set local role anon;
select pg_temp.check(pg_temp.err($q$select public.org_service_on('10000000-0000-0000-0000-000000000091','fees')$q$) is not null, 'anon cannot call org_service_on');
reset role;
set local role service_role;
select pg_temp.check(public.org_service_on('10000000-0000-0000-0000-000000000093','fees'), 'Worker calls org_service_on');
select pg_temp.check((select suspend_keep_on = '{}' from public.organizations where id = '10000000-0000-0000-0000-000000000093'), 'Worker reads the list');
reset role;

select 'SUSPEND SERVICES TESTS PASSED';
rollback;
