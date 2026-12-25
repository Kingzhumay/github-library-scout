-- Step 13E-1 checks. Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/referrals.test.sql
-- Ends with "REFERRAL TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- A = referrer, B = referred (via server, like create-owner), C = same phone as A, D = paid before being referred
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000f0'),('00000000-0000-0000-0000-0000000000f1'),
 ('00000000-0000-0000-0000-0000000000f2'),('00000000-0000-0000-0000-0000000000f3');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000f1','Org A','Asha','9000000021',(select id from plans where name='Basic'), lp_today()+10);
select pg_temp.check((select referral_code ~ '^[A-Z2-9]{6}$' from public.organizations where id='10000000-0000-0000-0000-0000000000f1'), 'new library gets a 6-char code');
-- server (auth.uid() null) creates B with referred_by = A
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry,referred_by) values
 ('10000000-0000-0000-0000-0000000000f2','Org B','Bina','9000000022',(select id from plans where name='Basic'), lp_today()+3,
  '10000000-0000-0000-0000-0000000000f1');
select pg_temp.check((select status = 'pending' and amount = 100 from public.referral_rewards
  where referred_org_id='10000000-0000-0000-0000-0000000000f2'), 'reward row created as pending');
select pg_temp.check(pg_temp.err($q$insert into public.organizations(name,owner_name,phone,referred_by) values ('Org C','Asha','+91 90000 00021','10000000-0000-0000-0000-0000000000f1')$q$) like '%LP_REFERRAL_SELF%', 'same phone = self referral blocked');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000f4','Org D','Dev','9000000024',(select id from plans where name='Basic'), lp_today()+30);
insert into public.plan_history(org_id,type,days,amount,mode,start_date,end_date) values
 ('10000000-0000-0000-0000-0000000000f4','paid',30,499,'cash',lp_today(),lp_today()+29);
select pg_temp.check(pg_temp.err($q$update public.organizations set referred_by='10000000-0000-0000-0000-0000000000f1' where id='10000000-0000-0000-0000-0000000000f4'$q$) like '%LP_REFERRAL_TOO_LATE%', 'cannot refer a library that already paid');
select pg_temp.check(pg_temp.err($q$update public.organizations set referred_by='10000000-0000-0000-0000-0000000000f4' where id='10000000-0000-0000-0000-0000000000f2'$q$) like '%LP_REFERRAL_LOCKED%', 'referred only once');
select pg_temp.check(pg_temp.fails($q$update public.organizations set referred_by=id where id='10000000-0000-0000-0000-0000000000f4'$q$), 'cannot refer itself');

insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000f0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000f1','owner','10000000-0000-0000-0000-0000000000f1',false),
 ('00000000-0000-0000-0000-0000000000f2','owner','10000000-0000-0000-0000-0000000000f2',false),
 ('00000000-0000-0000-0000-0000000000f3','staff','10000000-0000-0000-0000-0000000000f1',false);

-- owners cannot set or change referred_by / codes, or touch rewards
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f2');
update public.organizations set referred_by = null where id='10000000-0000-0000-0000-0000000000f2';
select pg_temp.check((select referred_by from public.organizations where id='10000000-0000-0000-0000-0000000000f2') = '10000000-0000-0000-0000-0000000000f1', 'owner cannot change referred_by');
select pg_temp.check((select count(*) from public.referral_rewards) = 0, 'referred owner sees no rewards');
select pg_temp.check(pg_temp.fails($q$insert into public.referral_rewards(referrer_org_id,referred_org_id) values ('10000000-0000-0000-0000-0000000000f2','10000000-0000-0000-0000-0000000000f4')$q$), 'owner cannot create rewards');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select pg_temp.check((select count(*) from public.referral_rewards) = 1, 'referrer sees its reward');
update public.referral_rewards set status = 'earned';
select pg_temp.check((select status from public.referral_rewards) = 'pending', 'owner cannot mark reward earned');
select pg_temp.check((select count(*) from public.lp_my_referrals() where library_name = 'Org B' and status = 'pending') = 1, 'Mere referrals list');
-- no discount while pending
select pg_temp.check(pg_temp.err($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,referral_discount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),30,499,100,399,'500000000001')$q$) like '%LP_REFERRAL_DISCOUNT%', 'no discount while reward pending');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f3');
select pg_temp.check((select count(*) from public.referral_rewards) = 0, 'staff sees no rewards');

-- B pays (request) and super admin verifies -> A's reward earned
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f2');
insert into public.payment_requests(id,org_id,plan_id,days,list_amount,amount_paid,utr) values
 ('70000000-0000-0000-0000-0000000000f2','10000000-0000-0000-0000-0000000000f2',(select id from plans where name='Basic'),30,499,499,'500000000002');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
select pg_temp.check((select status from public.referral_rewards) = 'pending', 'still pending before verify');
select public.lp_verify_payment_request('70000000-0000-0000-0000-0000000000f2');
select pg_temp.check((select status from public.referral_rewards) = 'earned', 'earned after first verified payment');

-- A uses it: over-claim blocked, fee-cap blocked, ₹100 ok, second pending claim blocked
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select pg_temp.check(pg_temp.err($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,referral_discount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),30,499,200,299,'500000000003')$q$) like '%LP_REFERRAL_DISCOUNT%', 'cannot claim more than earned');
select pg_temp.check(pg_temp.fails($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,discount,referral_discount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),30,150,60,100,1,'500000000004')$q$), 'discounts cannot exceed the fee');
insert into public.payment_requests(id,org_id,plan_id,days,list_amount,referral_discount,amount_paid,utr) values
 ('70000000-0000-0000-0000-0000000000f1','10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),30,499,100,399,'500000000005');
select pg_temp.check(pg_temp.err($q$insert into public.payment_requests(org_id,plan_id,days,list_amount,referral_discount,amount_paid,utr) values ('10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),30,499,100,399,'500000000006')$q$) like '%LP_REFERRAL_DISCOUNT%', 'same reward cannot be claimed twice');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
select pg_temp.check(public.lp_verify_payment_request('70000000-0000-0000-0000-0000000000f1') = lp_today()+40, 'referrer verify extends plan');
select pg_temp.check((select status = 'used' and used_request_id = '70000000-0000-0000-0000-0000000000f1' from public.referral_rewards), 'reward marked used');
select pg_temp.check((select note like '%referral%' from public.plan_history where org_id='10000000-0000-0000-0000-0000000000f1'), 'income note mentions referral');

-- B pays again: no second reward
insert into public.plan_history(org_id,type,days,amount,mode,start_date,end_date) values
 ('10000000-0000-0000-0000-0000000000f2','paid',30,499,'cash',lp_today(),lp_today()+29);
select pg_temp.check((select count(*) from public.referral_rewards) = 1, 'one reward per referral');
reset role;

-- deleting the paying entry before use puts the reward back to pending (fresh case: D refers E)
select pg_temp.act_as(null);
insert into public.organizations(id,name,owner_name,phone,referred_by) values
 ('10000000-0000-0000-0000-0000000000f5','Org E','Esha','9000000025','10000000-0000-0000-0000-0000000000f4');
insert into public.plan_history(id,org_id,type,days,amount,mode,start_date,end_date) values
 ('80000000-0000-0000-0000-0000000000f5','10000000-0000-0000-0000-0000000000f5','free_trial',7,0,'free',lp_today(),lp_today()+6);
select pg_temp.check((select status from public.referral_rewards where referred_org_id='10000000-0000-0000-0000-0000000000f5') = 'pending', 'free trial earns nothing');
insert into public.plan_history(id,org_id,type,days,amount,mode,start_date,end_date) values
 ('80000000-0000-0000-0000-0000000000f6','10000000-0000-0000-0000-0000000000f5','paid',30,499,'upi',lp_today(),lp_today()+29);
select pg_temp.check((select status from public.referral_rewards where referred_org_id='10000000-0000-0000-0000-0000000000f5') = 'earned', 'Add library payment earns');
delete from public.plan_history where id='80000000-0000-0000-0000-0000000000f6';
select pg_temp.check((select status from public.referral_rewards where referred_org_id='10000000-0000-0000-0000-0000000000f5') = 'pending', 'deleted payment -> back to pending');

select 'REFERRAL TESTS PASSED' as result;
rollback;
