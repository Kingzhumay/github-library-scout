-- LibraryPro foundation rule tests. Run on a throwaway database AFTER the migration:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/foundation_rules.test.sql
-- Every check raises an exception on failure; the script ends with "ALL TESTS PASSED".
begin;

create or replace function pg_temp.expect_error(q text, code_prefix text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if position(code_prefix in sqlerrm) = 0 and code_prefix <> '*' then
      raise exception 'expected % but got: %', code_prefix, sqlerrm; end if;
    return; end;
  raise exception 'expected error % but query succeeded: %', code_prefix, q;
end $$;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- ---------- fixtures (as table owner, RLS bypassed; triggers still run) ----------
insert into auth.users(id) values
 ('00000000-0000-0000-0000-00000000000a'), -- super admin
 ('00000000-0000-0000-0000-0000000000a1'), -- owner A
 ('00000000-0000-0000-0000-0000000000b1'), -- owner B
 ('00000000-0000-0000-0000-0000000000a2'); -- staff of A
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-00000000000a','Org A','Ravi','9000000001',(select id from plans where name='Basic'), lp_today()+30),
 ('10000000-0000-0000-0000-00000000000b','Org B','Sita','9000000002',(select id from plans where name='Pro'),   lp_today()+30);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-00000000000a','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000a1','owner','10000000-0000-0000-0000-00000000000a',true),
 ('00000000-0000-0000-0000-0000000000b1','owner','10000000-0000-0000-0000-00000000000b',false),
 ('00000000-0000-0000-0000-0000000000a2','staff','10000000-0000-0000-0000-00000000000a',false);
insert into public.branches(id,org_id,name,general_seats) values
 ('20000000-0000-0000-0000-00000000000a','10000000-0000-0000-0000-00000000000a','A Main',1),
 ('20000000-0000-0000-0000-00000000000b','10000000-0000-0000-0000-00000000000b','B Main',0);
insert into public.seats(id,branch_id,seat_no) values
 ('30000000-0000-0000-0000-00000000000a','20000000-0000-0000-0000-00000000000a','S1'),
 ('30000000-0000-0000-0000-00000000000b','20000000-0000-0000-0000-00000000000b','S1');
insert into public.students(id,branch_id,name) values
 ('40000000-0000-0000-0000-0000000000a1','20000000-0000-0000-0000-00000000000a','Aman'),
 ('40000000-0000-0000-0000-0000000000a2','20000000-0000-0000-0000-00000000000a','Bina'),
 ('40000000-0000-0000-0000-0000000000a3','20000000-0000-0000-0000-00000000000a','Chetan'),
 ('40000000-0000-0000-0000-0000000000b1','20000000-0000-0000-0000-00000000000b','Deepa');
insert into public.staff_permissions(user_id,org_id,branch_ids,can_view_seats) values
 ('00000000-0000-0000-0000-0000000000a2','10000000-0000-0000-0000-00000000000a','{20000000-0000-0000-0000-00000000000a}',true);

-- ---------- 1. limits (Basic: 1 branch, 50 seats, 2 shifts) ----------
select pg_temp.expect_error($q$insert into branches(org_id,name) values ('10000000-0000-0000-0000-00000000000a','A Second')$q$,'LP_LIMIT_BRANCHES');
insert into shifts(branch_id,name,start_time,end_time,bit) values
 ('20000000-0000-0000-0000-00000000000a','Morning','06:00','12:00',1),
 ('20000000-0000-0000-0000-00000000000a','Evening','17:00','22:00',4);
select pg_temp.expect_error($q$insert into shifts(branch_id,name,start_time,end_time,bit) values ('20000000-0000-0000-0000-00000000000a','Noon','12:00','17:00',2)$q$,'LP_LIMIT_SHIFTS');

-- ---------- 2. owner A via RLS ----------
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check((select count(*) from students) = 3, 'owner A sees only own 3 students');
select pg_temp.check((select count(*) from organizations) = 1, 'owner A sees only own org');
select pg_temp.expect_error($q$insert into students(branch_id,name) values ('20000000-0000-0000-0000-00000000000b','Hack')$q$,'row-level security');

-- seat overlap: morning(1) + evening(4) ok on same seat; full day (1|4=5) clashes
insert into bookings(id,branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date,fee) values
 ('50000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a1','30000000-0000-0000-0000-00000000000a','regular',1,lp_today(),lp_today()+29,800);
insert into bookings(branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date,fee) values
 ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a2','30000000-0000-0000-0000-00000000000a','regular',4,lp_today(),lp_today()+29,700);
select pg_temp.expect_error($q$insert into bookings(branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date) values ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a3','30000000-0000-0000-0000-00000000000a','trial',5,lp_today()+5,lp_today()+7)$q$,'LP_SEAT_OVERLAP');
-- same seat, later non-overlapping dates is fine
insert into bookings(branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date) values
 ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a3','30000000-0000-0000-0000-00000000000a','regular',5,lp_today()+60,lp_today()+89);
-- cross-branch seat rejected
select pg_temp.expect_error($q$insert into bookings(branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date) values ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a3','30000000-0000-0000-0000-00000000000b','regular',2,lp_today(),lp_today()+1)$q$,'*');

-- general capacity = 1 per shift
insert into bookings(branch_id,student_id,kind,slot_mask,start_date,end_date) values
 ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a3','general',1,lp_today(),lp_today()+29);
select pg_temp.expect_error($q$insert into bookings(branch_id,student_id,kind,slot_mask,start_date,end_date) values ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a2','general',1,lp_today(),lp_today()+10)$q$,'LP_GENERAL_FULL');
insert into bookings(branch_id,student_id,kind,slot_mask,start_date,end_date) values
 ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a2','general',4,lp_today(),lp_today()+10);

-- freeze adds days
insert into booking_freezes(booking_id,from_date,to_date,days) values ('50000000-0000-0000-0000-000000000001',lp_today()+3,lp_today()+7,1);
select pg_temp.check((select end_date from bookings where id='50000000-0000-0000-0000-000000000001') = lp_today()+34, 'freeze of 5 days extends end_date');

-- invoices + balance view
insert into payments(branch_id,student_id,booking_id,amount,mode) values
 ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a1','50000000-0000-0000-0000-000000000001',500,'upi'),
 ('20000000-0000-0000-0000-00000000000a','40000000-0000-0000-0000-0000000000a1','50000000-0000-0000-0000-000000000001',100,'cash');
select pg_temp.check((select array_agg(invoice_no order by invoice_no) from payments) =
  array['LIB'||(select branch_no from branches where id='20000000-0000-0000-0000-00000000000a')||'-0001',
        'LIB'||(select branch_no from branches where id='20000000-0000-0000-0000-00000000000a')||'-0002'], 'branch-wise invoice numbers');
select pg_temp.expect_error($q$update payments set invoice_no='X' where amount=100$q$,'LP_INVOICE_LOCKED');
select pg_temp.check((select balance_due from booking_balances where booking_id='50000000-0000-0000-0000-000000000001') = 200, 'balance = 800 - 600');
select pg_temp.check((select days_left from booking_balances where booking_id='50000000-0000-0000-0000-000000000001') = 34, 'days_left computed');

-- profile guard
select pg_temp.expect_error($q$update profiles set role='super_admin' where user_id=auth.uid()$q$,'LP_PROFILE_LOCKED');
update profiles set must_change_password=false, language='hinglish' where user_id=auth.uid();

-- ---------- 3. staff of A: assigned branch, flags ----------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
select pg_temp.check((select count(*) from students) = 3, 'staff sees assigned branch students');
select pg_temp.check((select count(*) from bookings) > 0, 'staff with can_view_seats sees bookings');
select pg_temp.check((select count(*) from payments) = 0, 'staff without can_collect_fees sees no payments');
select pg_temp.expect_error($q$insert into students(branch_id,name) values ('20000000-0000-0000-0000-00000000000a','NoFlag')$q$,'row-level security');

-- ---------- 4. plan lock: expired org can read, not write ----------
reset role;
update organizations set plan_expiry = lp_today()-1 where id='10000000-0000-0000-0000-00000000000a';
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select pg_temp.check((select count(*) from students) = 3, 'expired owner can still read');
select pg_temp.check((select is_locked from org_status) = true, 'org_status shows locked');
select pg_temp.expect_error($q$insert into students(branch_id,name) values ('20000000-0000-0000-0000-00000000000a','Late')$q$,'row-level security');
select pg_temp.check((select count(*) from platform_settings) >= 2 and not exists (select 1 from platform_settings where not is_public), 'only public settings visible');

-- ---------- 5. super admin sees everything ----------
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select count(*) from students) = 4, 'super admin sees all students');
insert into students(branch_id,name) values ('20000000-0000-0000-0000-00000000000a','By admin');

-- ---------- 6. anonymous sees nothing ----------
select pg_temp.act_as(null);
select pg_temp.check((select count(*) from students) = 0, 'no session sees nothing');

select 'ALL TESTS PASSED' as result;
rollback;
