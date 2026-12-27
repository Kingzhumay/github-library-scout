-- 27 Dec checks for feature updates + plan targeting. Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/feature_updates.test.sql
-- Ends with "FEATURE UPDATE TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin begin execute q; exception when others then return true; end; return false; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

insert into public.plans(id,name,price,max_seats,max_branches,max_shifts,active) values ('40000000-0000-0000-0000-0000000000f9','Future Plan',999,50,1,4,true);
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000f0'),('00000000-0000-0000-0000-0000000000f1'),('00000000-0000-0000-0000-0000000000f2');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000f1','Org A','Asha','9000000041',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-0000000000f2','Org B','Bala','9000000042','40000000-0000-0000-0000-0000000000f9', lp_today()+10);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000f0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000f1','owner','10000000-0000-0000-0000-0000000000f1',false),
 ('00000000-0000-0000-0000-0000000000f2','owner','10000000-0000-0000-0000-0000000000f2',false);

set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
insert into public.announcements(title,message,kind,status,release_id,highlights) values
 ('Draft update','x','update','draft','2026-12-27-a','[{"type":"new","emoji":"✨","title":"A","text":"B"}]');
insert into public.announcements(title,message,kind,status,plan_ids) values
 ('Only future plan','x','update','published',array['40000000-0000-0000-0000-0000000000f9'::uuid]);
insert into public.announcements(title,message) values ('Old style notice','x');
insert into public.announcements(title,message,status,release_id) values ('Skipped','x','skipped','2026-12-27-b');
select pg_temp.check((select count(*) = 4 from public.announcements where title in ('Draft update','Only future plan','Old style notice','Skipped')), 'super admin sees drafts too');
select pg_temp.check((select kind='notice' and status='published' and plan_ids='{}' from public.announcements where title='Old style notice'), 'defaults keep old behaviour');
select pg_temp.check(pg_temp.fails($q$insert into public.announcements(title,message,release_id) values ('Dup','x','2026-12-27-a')$q$), 'same release cannot be sent twice');
select pg_temp.check(pg_temp.fails($q$insert into public.announcements(title,message,kind) values ('Bad','x','other')$q$), 'kind checked');
select pg_temp.check(pg_temp.fails($q$insert into public.announcements(title,message,status) values ('Bad','x','sent')$q$), 'status checked');
select pg_temp.check(pg_temp.fails($q$insert into public.announcements(title,message,highlights) values ('Bad','x','{"a":1}')$q$), 'highlights must be a list');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select pg_temp.check((select count(*) = 0 from public.announcements where title in ('Draft update','Skipped')), 'owner never sees drafts or skipped');
select pg_temp.check((select count(*) = 0 from public.announcements where title = 'Only future plan'), 'Basic plan owner does not get a Future Plan update');
select pg_temp.check((select count(*) = 1 from public.announcements where title = 'Old style notice'), 'notice for all plans still reaches owner');
select pg_temp.check(pg_temp.fails($q$insert into public.announcements(title,message) values ('Hack','x')$q$), 'owner cannot create announcements');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f2');
select pg_temp.check((select count(*) = 1 from public.announcements where title = 'Only future plan'), 'new plan owner gets the update meant for that plan');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000f0');
update public.announcements set status='published' where title='Draft update';
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select pg_temp.check((select count(*) = 1 from public.announcements where title = 'Draft update'), 'approved draft reaches owner');
reset role;
select 'FEATURE UPDATE TESTS PASSED';
rollback;
