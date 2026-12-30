-- Step 7.4a checks (31 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/library_announcements.test.sql
-- Ends with "LIBRARY ANNOUNCEMENT TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;
create or replace function pg_temp.v(o uuid) returns bigint language sql as $$
  select coalesce((select version from public.library_versions where org_id = o and table_name = 'announcements'), 0) $$;

-- the migration runs twice without error
\i supabase/migrations/20261231001000_library_announcements.sql
\i supabase/migrations/20261231001000_library_announcements.sql

-- d0 super admin, d1 owner A, d2 owner B, d3 staff A, d4 owner C (expired library)
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000d0'),('00000000-0000-0000-0000-0000000000d1'),
 ('00000000-0000-0000-0000-0000000000d2'),('00000000-0000-0000-0000-0000000000d3'),('00000000-0000-0000-0000-0000000000d4');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000d1','Org A','Asha','9000000071',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-0000000000d2','Org B','Bharat','9000000072',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-0000000000d4','Org C','Chetan','9000000074',(select id from plans where name='Basic'), lp_today()-1);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000d0','super_admin',null,false),
 ('00000000-0000-0000-0000-0000000000d1','owner','10000000-0000-0000-0000-0000000000d1',false),
 ('00000000-0000-0000-0000-0000000000d2','owner','10000000-0000-0000-0000-0000000000d2',false),
 ('00000000-0000-0000-0000-0000000000d3','staff','10000000-0000-0000-0000-0000000000d1',false),
 ('00000000-0000-0000-0000-0000000000d4','owner','10000000-0000-0000-0000-0000000000d4',false);

set local role authenticated;

-- owner A writes for own library
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(id,org_id,title,message) values
  ('50000000-0000-0000-0000-0000000000d1','10000000-0000-0000-0000-0000000000d1','Holiday','Library band rahegi 1 Jan')$q$) is null, 'owner adds announcement');
select pg_temp.check((select created_by from public.library_announcements where id = '50000000-0000-0000-0000-0000000000d1') = '00000000-0000-0000-0000-0000000000d1', 'created_by = owner');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000d1') = 1, 'insert bumps announcements version');
select pg_temp.check((public.lp_library_versions())->>'announcements' = '1', 'RPC returns announcements version');
select pg_temp.check((select count(*) from jsonb_object_keys(public.lp_library_versions())) = 9, 'RPC returns 9 lists');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message) values
  ('10000000-0000-0000-0000-0000000000d2','x','y')$q$) is not null, 'owner cannot write for other library');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message,source) values
  ('10000000-0000-0000-0000-0000000000d1','x','y','auto')$q$) is not null, 'owner cannot write auto messages');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message,created_by) values
  ('10000000-0000-0000-0000-0000000000d1','x','y','00000000-0000-0000-0000-0000000000d3')$q$) is not null, 'owner cannot fake created_by');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message,push_sent) values
  ('10000000-0000-0000-0000-0000000000d1','x','y',5)$q$) is not null, 'owner cannot fake push result');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message) values
  ('10000000-0000-0000-0000-0000000000d1','   ','y')$q$) is not null, 'empty title refused');
select pg_temp.check(pg_temp.err(format($q$insert into public.library_announcements(org_id,title,message) values
  ('10000000-0000-0000-0000-0000000000d1',%L,'y')$q$, repeat('t', 81))) is not null, 'title over 80 refused');
select pg_temp.check(pg_temp.err(format($q$insert into public.library_announcements(org_id,title,message) values
  ('10000000-0000-0000-0000-0000000000d1','x',%L)$q$, repeat('m', 1001))) is not null, 'message over 1000 refused');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000d1') = 1, 'refused inserts do not bump');

-- owner edits text, cannot change library / push result
select pg_temp.check(pg_temp.err($q$update public.library_announcements set message = 'Library 1 aur 2 Jan band'
  where id = '50000000-0000-0000-0000-0000000000d1'$q$) is null, 'owner edits message');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000d1') = 2, 'edit bumps version');
select pg_temp.check(pg_temp.err($q$update public.library_announcements set push_sent = 99
  where id = '50000000-0000-0000-0000-0000000000d1'$q$) like '%only title, message and expiry%', 'owner cannot change push result');
select pg_temp.check(pg_temp.err($q$update public.library_announcements set org_id = '10000000-0000-0000-0000-0000000000d2'
  where id = '50000000-0000-0000-0000-0000000000d1'$q$) is not null, 'owner cannot move to other library');

-- an expired announcement: owner still sees it, staff does not
insert into public.library_announcements(id,org_id,title,message,expires_at) values
  ('50000000-0000-0000-0000-0000000000d2','10000000-0000-0000-0000-0000000000d1','Old','Purani suchna', now() - interval '1 hour');
select pg_temp.check((select count(*) from public.library_announcements) = 2, 'owner sees own 2 (incl. expired)');

-- staff of A: reads live ones only, cannot write
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d3');
select pg_temp.check((select count(*) from public.library_announcements) = 1, 'staff sees only live announcement');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message) values
  ('10000000-0000-0000-0000-0000000000d1','x','y')$q$) is not null, 'staff cannot add');
update public.library_announcements set title = 'hacked';
select pg_temp.check((select title from public.library_announcements limit 1) = 'Holiday', 'staff update changes nothing');
delete from public.library_announcements;
select pg_temp.check((select count(*) from public.library_announcements) = 1, 'staff delete removes nothing');

-- owner B sees nothing of A
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d2');
select pg_temp.check((select count(*) from public.library_announcements) = 0, 'other owner sees nothing');
update public.library_announcements set title = 'x';
delete from public.library_announcements;
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000d2') = 0, 'other library version stays 0');

-- expired library: owner cannot add (plan lock)
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d4');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message) values
  ('10000000-0000-0000-0000-0000000000d4','x','y')$q$) is not null, 'expired library cannot add');

-- super admin: reads all, can write auto messages for any library
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d0');
select pg_temp.check((select count(*) from public.library_announcements) = 2, 'super admin sees all');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message,source,created_by) values
  ('10000000-0000-0000-0000-0000000000d2','Auto','Holiday reminder','auto',null)$q$) is null, 'super admin adds auto message');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000d2') = 1, 'auto message bumps that library');

-- owner A deletes
select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1');
delete from public.library_announcements where id = '50000000-0000-0000-0000-0000000000d2';
select pg_temp.check((select count(*) from public.library_announcements) = 1, 'owner deletes own');
select pg_temp.check(pg_temp.v('10000000-0000-0000-0000-0000000000d1') = 4, 'delete bumps version');

-- anon: nothing
reset role;
set local role anon;
select pg_temp.check(pg_temp.err($q$select count(*) from public.library_announcements$q$) like '%permission denied%', 'anon cannot read');
reset role;

-- service key / SQL editor (no login): Worker writes push result
select pg_temp.act_as(null);
update public.library_announcements set pushed_at = now(), push_sent = 3 where id = '50000000-0000-0000-0000-0000000000d1';
select pg_temp.check((select push_sent from public.library_announcements where id = '50000000-0000-0000-0000-0000000000d1') = 3, 'service key sets push result');

-- library deleted forever: its announcements go too, no error
delete from public.organizations where id = '10000000-0000-0000-0000-0000000000d1';
select pg_temp.check(not exists (select 1 from public.library_announcements where org_id = '10000000-0000-0000-0000-0000000000d1'), 'deleted library: announcements gone');

select 'LIBRARY ANNOUNCEMENT TESTS PASSED';
rollback;
