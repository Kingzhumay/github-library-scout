-- Step 13D-1 checks. Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/payment_requests.test.sql
-- Ends with "PAYMENT REQUEST TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000d0'),('00000000-0000-0000-0000-0000000000d1'),
 ('00000000-0000-0000-0000-0000000000d2'),('00000000-0000-0000-0000-0000000000e1');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000d0','Org D','Ravi','9000000011',(select id from plans where name='Basic'), lp_today()+5),
 ('10000000-0000-0000-0000-0000000000e0','Org E','Sita','9000000012',(select id from plans where name='Basic'), lp_today()-3);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000d0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000d1','owner','10000000-0000-0000-0000-0000000000d0',false),
 ('00000000-0000-0000-0000-0000000000d2','staff','10000000-0000-0000-0000-0000000000d0',false),
 ('00000000-0000-0000-0000-0000000000e1','owner','10000000-0000-0000-0000-0000000000e0',false);
insert into public.offers(id,name,kind,value,start_date,end_date,max_uses) values
 ('60000000-0000-0000-0000-0000000000d0','New year','percent',10,lp_today()-1,lp_today()+10,1),
 ('60000000-0000-0000-0000-0000000000d1','Old','flat',50,lp_today()-20,lp_today()-10,null);

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select pg_temp.check((select count(*) from public.offers) = 1, 'owner sees only running offers');
select pg_temp.check(pg_temp.fails($q$insert into public.offers(name,kind,value,start_date,end_date) values ('x','flat',1,lp_today(),lp_today())$q$), 'owner cannot create offers');
insert into public.payment_requests(id,org_id,plan_id,days,offer_id,list_amount,discount,amount_paid,utr) values
 ('70000000-0000-0000-0000-0000000000d0','10000000-0000-0000-0000-0000000000d0',(select id from plans where name='Pro'),30,
  '60000000-0000-0000-0000-0000000000d0',999,99.9,899.1,'123456789012');
select pg_temp.check(pg_temp.fails($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000d0',(select id from plans where name='Pro'),30,999,999,'123456789012')$q$), 'same UTR twice blocked');
select pg_temp.check(pg_temp.fails($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000d0',(select id from plans where name='Pro'),30,999,999,'12345')$q$), 'UTR must be 12 digits');
select pg_temp.check(pg_temp.fails($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,amount_paid,utr,status) values ('10000000-0000-0000-0000-0000000000d0',(select id from plans where name='Pro'),30,999,999,'111111111111','verified')$q$), 'owner cannot self-verify');
select pg_temp.check(pg_temp.fails($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000e0',(select id from plans where name='Pro'),30,999,999,'222222222222')$q$), 'owner cannot submit for another library');
select pg_temp.check(pg_temp.fails($q$select public.lp_verify_payment_request('70000000-0000-0000-0000-0000000000d0')$q$), 'owner cannot verify');
update public.payment_requests set status = 'verified' where id = '70000000-0000-0000-0000-0000000000d0';
select pg_temp.check((select status from public.payment_requests where id = '70000000-0000-0000-0000-0000000000d0') = 'pending', 'owner cannot update');
-- expired owner can still submit
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
insert into public.payment_requests(id,org_id,plan_id,days,list_amount,amount_paid,utr) values
 ('70000000-0000-0000-0000-0000000000e0','10000000-0000-0000-0000-0000000000e0',(select id from plans where name='Basic'),30,499,499,'333333333333');
select pg_temp.check((select count(*) from public.payment_requests) = 1, 'owner sees only own requests');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d2');
select pg_temp.check((select count(*) from public.payment_requests) = 0, 'staff sees no requests');
select pg_temp.check(pg_temp.fails($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000d0',(select id from plans where name='Pro'),30,999,999,'444444444444')$q$), 'staff cannot submit');

-- Super admin verifies: running plan → starts day after expiry; expired → starts today.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d0');
select pg_temp.check(public.lp_verify_payment_request('70000000-0000-0000-0000-0000000000d0') = lp_today()+35, 'running plan extended from expiry');
select pg_temp.check(public.lp_verify_payment_request('70000000-0000-0000-0000-0000000000e0') = lp_today()+29, 'expired plan restarts today');
select pg_temp.check(pg_temp.fails($q$select public.lp_verify_payment_request('70000000-0000-0000-0000-0000000000d0')$q$), 'cannot verify twice');
select pg_temp.check((select plan_id from public.organizations where id='10000000-0000-0000-0000-0000000000d0') = (select id from plans where name='Pro'), 'plan switched');
select pg_temp.check((select start_date = lp_today()+6 and amount = 899.1 and mode = 'upi' and type = 'paid'
  from public.plan_history where org_id='10000000-0000-0000-0000-0000000000d0'), 'income entry written');
select pg_temp.check((select used_count from public.offers where id='60000000-0000-0000-0000-0000000000d0') = 1, 'offer use counted');
select pg_temp.check(public.org_writable('10000000-0000-0000-0000-0000000000e0'), 'expired library unlocked after verify');
reset role;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
set local role authenticated;
select pg_temp.check((select count(*) from public.offers) = 0, 'offer hidden once max uses reached');
reset role;

select 'PAYMENT REQUEST TESTS PASSED' as result;
rollback;
