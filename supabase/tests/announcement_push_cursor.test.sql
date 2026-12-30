-- Step 7.4d2 checks (31 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/announcement_push_cursor.test.sql
-- Ends with "ANNOUNCEMENT PUSH CURSOR TESTS PASSED". Everything (except the line below) is rolled back.

-- Students get a login in Step 8 (8.1 adds the 'student' role for real). The test needs student
-- logins now, and a new enum value can only be used after commit, so it is added here first.
-- Throwaway database only. Same "if not exists" as 8.1 will use, so nothing clashes.
alter type public.app_role add value if not exists 'student';

begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- the migration runs twice without error
\i supabase/migrations/20261231013000_announcement_push_cursor.sql
\i supabase/migrations/20261231013000_announcement_push_cursor.sql

-- e1 owner A, e2 owner B, 130 students in A (1 phone each, 2 phones for the first), 3 students in B
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000e1'),('00000000-0000-0000-0000-0000000000e2');
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000e1','Org A','Asha','9000000081',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-0000000000e2','Org B','Bharat','9000000082',(select id from plans where name='Basic'), lp_today()+10);
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-0000000000e1','owner','10000000-0000-0000-0000-0000000000e1',false),
 ('00000000-0000-0000-0000-0000000000e2','owner','10000000-0000-0000-0000-0000000000e2',false);

create temp table studs as
  select gen_random_uuid() as uid, case when g <= 130 then 'A' else 'B' end as lib, g
  from generate_series(1, 133) g;
insert into auth.users(id) select uid from studs;
insert into public.profiles(user_id,role,org_id,must_change_password)
  select uid, 'student', case lib when 'A' then '10000000-0000-0000-0000-0000000000e1'::uuid
                                   else '10000000-0000-0000-0000-0000000000e2'::uuid end, false from studs;
insert into public.push_subscriptions(user_id, device_id, endpoint, p256dh, auth)
  select uid, 'dev' || lpad(g::text, 6, '0'), 'https://push.example/' || g, repeat('P', 87), repeat('a', 22) from studs;
insert into public.push_subscriptions(user_id, device_id, endpoint, p256dh, auth)
  select uid, 'dev2' || lpad(g::text, 6, '0'), 'https://push.example/x' || g, repeat('P', 87), repeat('a', 22) from studs where g = 1;
-- the owner's own phone is not a student phone
insert into public.push_subscriptions(user_id, device_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-0000000000e1', 'ownerdev1', 'https://push.example/owner', repeat('P', 87), repeat('a', 22));

insert into public.library_announcements(id,org_id,title,message,created_by) values
 ('50000000-0000-0000-0000-0000000000e1','10000000-0000-0000-0000-0000000000e1','Holiday','Band rahegi','00000000-0000-0000-0000-0000000000e1'),
 ('50000000-0000-0000-0000-0000000000e2','10000000-0000-0000-0000-0000000000e2','Notice','Kal jaldi','00000000-0000-0000-0000-0000000000e2');

select pg_temp.check((select push_cursor is null and push_total = 0 from public.library_announcements
  where id = '50000000-0000-0000-0000-0000000000e1'), 'new columns start empty');

-- owners: cannot fake the new push fields, cannot call the RPCs
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message,push_total) values
  ('10000000-0000-0000-0000-0000000000e1','x','y',5)$q$) is not null, 'owner cannot insert push_total');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message,push_cursor) values
  ('10000000-0000-0000-0000-0000000000e1','x','y',gen_random_uuid())$q$) is not null, 'owner cannot insert push_cursor');
select pg_temp.check(pg_temp.err($q$update public.library_announcements set push_total = 9
  where id = '50000000-0000-0000-0000-0000000000e1'$q$) like '%only title, message and expiry%', 'owner cannot change push_total');
select pg_temp.check(pg_temp.err($q$update public.library_announcements set push_cursor = gen_random_uuid()
  where id = '50000000-0000-0000-0000-0000000000e1'$q$) like '%only title, message and expiry%', 'owner cannot change push_cursor');
select pg_temp.check(pg_temp.err($q$update public.library_announcements set title = 'Holiday 1 Jan'
  where id = '50000000-0000-0000-0000-0000000000e1'$q$) is null, 'owner still edits text');
select pg_temp.check(pg_temp.err($q$select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', true)$q$) like '%permission denied%', 'owner cannot call lp_ann_push_next');
select pg_temp.check(pg_temp.err($q$select public.lp_ann_push_add_sent('50000000-0000-0000-0000-0000000000e1', 5)$q$) like '%permission denied%', 'owner cannot call lp_ann_push_add_sent');
reset role;
set local role anon;
select pg_temp.check(pg_temp.err($q$select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', true)$q$) like '%permission denied%', 'anon cannot call lp_ann_push_next');
reset role;

-- service key (Worker)
select pg_temp.act_as(null);
set local role service_role;
create temp table got(part int, id uuid);
grant all on got to service_role;

select pg_temp.check(pg_temp.err($q$select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', false)$q$) like '%LP_ANN_NOT_STARTED%', 'later part before start refused');
select pg_temp.check(pg_temp.err($q$select public.lp_ann_push_next(gen_random_uuid(), true)$q$) like '%LP_NOT_FOUND%', 'unknown announcement refused');

-- part 1 (the tap): 120 phones, more left
create temp table r1 as select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', true) as j;
select pg_temp.check((select jsonb_array_length(j->'targets') from r1) = 120, 'part 1 hands out 120');
select pg_temp.check((select (j->>'more')::boolean and not (j->>'done')::boolean from r1), 'part 1: more left');
select pg_temp.check((select (j->>'total')::int from r1) = 131, 'total = 131 student phones (owner phone not counted)');
select pg_temp.check((select pushed_at is not null and push_total = 131 and push_cursor is not null
  from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e1'), 'row: started, total, cursor saved');
select pg_temp.check((select push_cursor from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e1')
  = (select (t->>'id')::uuid from r1, jsonb_array_elements(j->'targets') with ordinality x(t, i) where i = 120), 'cursor = last phone handed out');
select pg_temp.check((select bool_and(t ? 'endpoint' and t ? 'p256dh' and t ? 'auth') from r1, jsonb_array_elements(j->'targets') t), 'targets carry push keys');
insert into got select 1, (t->>'id')::uuid from r1, jsonb_array_elements(j->'targets') t;

-- second tap is refused (one announcement once)
select pg_temp.check(pg_temp.err($q$select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', true)$q$) like '%LP_ANN_ALREADY_SENT%', 'second tap refused');

select public.lp_ann_push_add_sent('50000000-0000-0000-0000-0000000000e1', 118);

-- part 2: the last 11, done
create temp table r2 as select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', false) as j;
select pg_temp.check((select jsonb_array_length(j->'targets') from r2) = 11, 'part 2 hands out the last 11');
select pg_temp.check((select not (j->>'more')::boolean and (j->>'done')::boolean from r2), 'part 2: done');
select pg_temp.check((select push_cursor is null from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e1'), 'cursor empty = done');
insert into got select 2, (t->>'id')::uuid from r2, jsonb_array_elements(j->'targets') t;
select pg_temp.check((select count(*) from got) = 131 and (select count(distinct id) from got) = 131, 'every phone exactly once');
select pg_temp.check(not exists (select 1 from got g join public.push_subscriptions ps on ps.id = g.id
  where ps.user_id = '00000000-0000-0000-0000-0000000000e1'), 'owner phone never handed out');
select pg_temp.check(not exists (select 1 from got g join public.push_subscriptions ps on ps.id = g.id
  join public.profiles p on p.user_id = ps.user_id where p.org_id <> '10000000-0000-0000-0000-0000000000e1'), 'no phone of another library');

select public.lp_ann_push_add_sent('50000000-0000-0000-0000-0000000000e1', 11);
select public.lp_ann_push_add_sent('50000000-0000-0000-0000-0000000000e1', -5);
select pg_temp.check((select push_sent from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e1') = 129, 'push_sent adds up parts (negative ignored)');

-- part 3 after done: nothing more
create temp table r3 as select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e1', false) as j;
select pg_temp.check((select jsonb_array_length(j->'targets') = 0 and (j->>'done')::boolean from r3), 'after done: 0 phones');

-- small library B: one part is enough; limit is capped at 120
create temp table r4 as select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e2', true, 500) as j;
select pg_temp.check((select jsonb_array_length(j->'targets') = 3 and (j->>'done')::boolean and (j->>'total')::int = 3 from r4), 'library B: 3 phones, done in one part');
select pg_temp.check((select push_cursor is null from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e2'), 'library B cursor empty');
select pg_temp.check((select push_sent from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e2') = 0, 'add_sent not called yet = 0');

-- add_sent does nothing on a not-started announcement
reset role;
insert into public.library_announcements(id,org_id,title,message,created_by) values
 ('50000000-0000-0000-0000-0000000000e3','10000000-0000-0000-0000-0000000000e2','N','M','00000000-0000-0000-0000-0000000000e2');
set local role service_role;
select public.lp_ann_push_add_sent('50000000-0000-0000-0000-0000000000e3', 4);
select pg_temp.check((select push_sent from public.library_announcements where id = '50000000-0000-0000-0000-0000000000e3') = 0, 'add_sent ignores not-started');
reset role;

-- library with no student phones: total 0, done at once
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-0000000000e3','Org C','Chetan','9000000083',(select id from plans where name='Basic'), lp_today()+10);
insert into public.library_announcements(id,org_id,title,message) values
 ('50000000-0000-0000-0000-0000000000e4','10000000-0000-0000-0000-0000000000e3','N','M');
create temp table r5 as select public.lp_ann_push_next('50000000-0000-0000-0000-0000000000e4', true) as j;
select pg_temp.check((select jsonb_array_length(j->'targets') = 0 and (j->>'done')::boolean and (j->>'total')::int = 0 from r5), 'no phones: done, total 0');

select 'ANNOUNCEMENT PUSH CURSOR TESTS PASSED' as result;
rollback;
