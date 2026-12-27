-- 27 Dec checks for lp_edit_subscription_entry + lp_delete_subscription_entry.
-- Run on a throwaway database AFTER all migrations. Ends with "EDIT/REMOVE ENTRY TESTS PASSED".
-- Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000f0'),('00000000-0000-0000-0000-0000000000f1');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000f1','Org F','Farah','9000000061',(select id from plans where name='Basic'), null);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000f0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000f1','owner','10000000-0000-0000-0000-0000000000f1',false);
insert into public.offers(id,name,kind,value,start_date,end_date) values
 ('60000000-0000-0000-0000-0000000000f0','Test','flat',10,lp_today()-1,lp_today()+10);

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
-- Two chained entries: A (30 days from today), B (30 days after A).
select lp_record_subscription('10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),
  'paid','cash',500,30,lp_today(),lp_today()+29,'A');
select lp_record_subscription('10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),
  'paid','cash',500,30,lp_today()+30,lp_today()+59,'B');
select pg_temp.check((select plan_expiry from organizations where id='10000000-0000-0000-0000-0000000000f1') = lp_today()+59, 'setup expiry');

-- Owner cannot edit or remove.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select pg_temp.check(pg_temp.fails($q$select lp_edit_subscription_entry((select id from plan_history where note='A'),1,'cash',30,lp_today(),null)$q$), 'owner cannot edit');
select pg_temp.check(pg_temp.fails($q$select lp_delete_subscription_entry((select id from plan_history where note='A'),true,null)$q$), 'owner cannot remove');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
-- Edit A: amount + mode + 10 more days → B and expiry move by 10.
select pg_temp.check(lp_edit_subscription_entry((select id from plan_history where note='A'),700,'upi',40,lp_today(),'A') = lp_today()+69, 'expiry moved +10');
select pg_temp.check((select amount = 700 and mode = 'upi' and end_date = lp_today()+39 from plan_history where note='A'), 'A saved');
select pg_temp.check((select start_date = lp_today()+40 and end_date = lp_today()+69 from plan_history where note='B'), 'B shifted');
select pg_temp.check((select count(*) from audit_log where action='subscription_entry_edited' and details ? 'before') = 1, 'edit audited');
-- Bad input changes nothing.
select pg_temp.check(pg_temp.fails($q$select lp_edit_subscription_entry((select id from plan_history where note='A'),0,'upi',40,lp_today(),'A')$q$), 'paid needs amount');
select pg_temp.check(pg_temp.fails($q$select lp_edit_subscription_entry((select id from plan_history where note='A'),10,'upi',0,lp_today(),'A')$q$), 'days > 0');
select pg_temp.check((select amount from plan_history where note='A') = 700, 'failed edit wrote nothing');
-- Amount-only edit leaves dates alone.
select pg_temp.check(lp_edit_subscription_entry((select id from plan_history where note='B'),450,'cash',30,lp_today()+40,'B') = lp_today()+69, 'amount-only keeps expiry');

-- Remove B (it set the expiry) with rollback → expiry back to A's end.
select pg_temp.check(lp_delete_subscription_entry((select id from plan_history where note='B'),true,'typo') = lp_today()+39, 'rollback to A');
select pg_temp.check((select count(*) from plan_history where org_id='10000000-0000-0000-0000-0000000000f1') = 1, 'B gone');
select pg_temp.check((select details->>'reason' from audit_log where action='subscription_entry_deleted') = 'typo', 'remove audited');

-- Entry from a verified UPI request: remove → request rejected, offer count back.
reset role;
insert into public.payment_requests(id,org_id,plan_id,days,offer_id,list_amount,discount,amount_paid,utr) values
 ('70000000-0000-0000-0000-0000000000f0','10000000-0000-0000-0000-0000000000f1',(select id from plans where name='Basic'),30,
  '60000000-0000-0000-0000-0000000000f0',499,10,489,'555555555555');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
select lp_verify_payment_request('70000000-0000-0000-0000-0000000000f0');
select pg_temp.check((select used_count from offers where id='60000000-0000-0000-0000-0000000000f0') = 1, 'offer used');
select pg_temp.check(lp_delete_subscription_entry((select id from plan_history where note like 'UTR 555555555555%'),true,'Wrong UTR') = lp_today()+39, 'UPI entry removed + rollback');
select pg_temp.check((select status = 'rejected' and reject_reason = 'Wrong UTR' from payment_requests where id='70000000-0000-0000-0000-0000000000f0'), 'request rejected');
select pg_temp.check((select used_count from offers where id='60000000-0000-0000-0000-0000000000f0') = 0, 'offer count back');

-- Remove without rollback keeps expiry; last entry with rollback → day before it started.
select pg_temp.check(lp_delete_subscription_entry((select id from plan_history where note='A'),false,null) = lp_today()+39, 'no rollback keeps expiry');
select pg_temp.check(pg_temp.fails($q$select lp_delete_subscription_entry('00000000-0000-0000-0000-00000000dead',true,null)$q$), 'unknown entry fails');
reset role;
select 'EDIT/REMOVE ENTRY TESTS PASSED';
rollback;
