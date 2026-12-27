-- 27 Dec checks for lp_record_subscription + kept receipt numbers. Run AFTER all migrations.
-- Ends with "RECORD/RECEIPT TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000c0'),('00000000-0000-0000-0000-0000000000c1');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000c1','Org R','Rita','9000000051',(select id from plans where name='Basic'), lp_today()+40);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000c0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000c1','owner','10000000-0000-0000-0000-0000000000c1',false);
insert into public.branches(id,org_id,name) values ('20000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1','Main');
insert into public.students(id,branch_id,name) values ('30000000-0000-0000-0000-0000000000c1','20000000-0000-0000-0000-0000000000c1','Ravi');

set local role authenticated;
-- Owner cannot call it.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select pg_temp.check(pg_temp.fails($q$select lp_record_subscription('10000000-0000-0000-0000-0000000000c1',(select id from plans where name='Basic'),'paid','upi',500,30,lp_today(),lp_today()+30)$q$), 'owner blocked');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c0');
select pg_temp.check((select lp_record_subscription('10000000-0000-0000-0000-0000000000c1',
  (select id from plans where name='Basic'),'paid','upi',500,30,lp_today()+40,lp_today()+70)) = lp_today()+70, 'extends expiry');
select pg_temp.check((select plan_expiry from organizations where id='10000000-0000-0000-0000-0000000000c1') = lp_today()+70, 'org saved');
select pg_temp.check((select count(*) from plan_history where org_id='10000000-0000-0000-0000-0000000000c1') = 1, 'one income row');
-- Backfill never shortens and is dated at its start.
select pg_temp.check((select lp_record_subscription('10000000-0000-0000-0000-0000000000c1',
  (select id from plans where name='Basic'),'paid','cash',500,30,lp_today()-20,lp_today()+10,'old',true)) = lp_today()+70, 'backfill keeps longer expiry');
select pg_temp.check((select (created_at at time zone 'Asia/Kolkata')::date from plan_history where note='old') = lp_today()-20, 'backfill dated at start');
-- Bad input: nothing written (all or nothing).
select pg_temp.check(pg_temp.fails($q$select lp_record_subscription('10000000-0000-0000-0000-0000000000c1',(select id from plans where name='Basic'),'paid','upi',0,30,lp_today(),lp_today()+30)$q$), 'paid needs amount');
select pg_temp.check(pg_temp.fails($q$select lp_record_subscription('10000000-0000-0000-0000-0000000000ff',(select id from plans where name='Basic'),'paid','upi',10,30,lp_today(),lp_today()+30)$q$), 'unknown org fails');
select pg_temp.check((select count(*) from plan_history where org_id='10000000-0000-0000-0000-0000000000c1') = 2, 'failed calls wrote nothing');
reset role;

-- Receipt numbers.
do $$ declare b bigint; begin
  select branch_no into b from branches where id='20000000-0000-0000-0000-0000000000c1';
  insert into payments(branch_id,student_id,amount,mode) values ('20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100,'cash');
  perform pg_temp.check((select invoice_no from payments order by created_at desc limit 1) = 'LIB'||b||'-0001', 'first number');
  insert into payments(branch_id,student_id,amount,mode,invoice_no) values ('20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100,'cash','LIB'||b||'-0007');
  perform pg_temp.check(exists(select 1 from payments where invoice_no='LIB'||b||'-0007'), 'restored number kept');
  insert into payments(id,branch_id,student_id,amount,mode) values ('40000000-0000-0000-0000-0000000000c1','20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100,'cash');
  perform pg_temp.check((select invoice_no from payments where id='40000000-0000-0000-0000-0000000000c1') = 'LIB'||b||'-0008', 'counter moved past kept number');
  insert into payments(id,branch_id,student_id,amount,mode,invoice_no) values ('40000000-0000-0000-0000-0000000000c2','20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100,'cash','LIB'||b||'-0008');
  perform pg_temp.check((select invoice_no from payments where id='40000000-0000-0000-0000-0000000000c2') = 'LIB'||b||'-0009', 'duplicate number gets a new one');
  insert into payments(id,branch_id,student_id,amount,mode,invoice_no) values ('40000000-0000-0000-0000-0000000000c3','20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100,'cash','HACK');
  perform pg_temp.check((select invoice_no from payments where id='40000000-0000-0000-0000-0000000000c3') = 'LIB'||b||'-0010', 'junk number replaced');
  -- Someone takes a future number with another prefix-free path: generator skips it.
  insert into payments(id,branch_id,student_id,amount,mode,invoice_no) values ('40000000-0000-0000-0000-0000000000c4','20000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c1',100,'cash','LIB'||(b+1000)||'-0001');
  perform pg_temp.check(exists(select 1 from payments where invoice_no='LIB'||(b+1000)||'-0001'), 'old-branch prefix kept');
  insert into announcements(title,message,target,banner) values ('t','m','all','t=tape;c=sun;s=mega;k=new');
  insert into announcements(title,message,target,banner) values ('t','m','all','classic');
  begin
    insert into announcements(title,message,target,banner) values ('t','m','all','<script>');
    raise exception 'bad banner accepted';
  exception when check_violation then null;
  end;
end $$;
select 'RECORD/RECEIPT TESTS PASSED';
rollback;
