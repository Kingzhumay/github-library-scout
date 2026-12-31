-- Step 8.4a checks (31 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/student_devices.test.sql
-- Ends with "STUDENT DEVICE TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;

-- the migration runs twice without error
\i supabase/migrations/20261231120000_student_devices.sql
\i supabase/migrations/20261231120000_student_devices.sql

-- 91 owner A, 92 staff A (branch A1 only), 93 owner B, 94 student login, 95 staff A (no branch)
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000000' || x)::uuid from unnest(array['91','92','93','94','95']) x;
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-000000000091','Org A','Asha','9000000091',(select id from plans where name='Pro'), lp_today()+10),
 ('10000000-0000-0000-0000-000000000093','Org B','Bharat','9000000093',(select id from plans where name='Basic'), lp_today()+10);
insert into public.branches(id,org_id,name) values
 ('20000000-0000-0000-0000-000000000091','10000000-0000-0000-0000-000000000091','A1'),
 ('20000000-0000-0000-0000-000000000092','10000000-0000-0000-0000-000000000091','A2'),
 ('20000000-0000-0000-0000-000000000093','10000000-0000-0000-0000-000000000093','B1');
select pg_temp.check((select students_per_phone from public.branches where id = '20000000-0000-0000-0000-000000000091') = 2, 'default 2 students per phone');
select pg_temp.check(pg_temp.err($q$update public.branches set students_per_phone = 4 where id = '20000000-0000-0000-0000-000000000091'$q$) is not null, 'max 3');
select pg_temp.check(pg_temp.err($q$update public.branches set students_per_phone = 0 where id = '20000000-0000-0000-0000-000000000091'$q$) is not null, 'min 1');

-- A1: s1..s4 ; A2: s5 ; B1: s6
insert into public.students(id,branch_id,name,phone) values
 ('30000000-0000-0000-0000-000000000091','20000000-0000-0000-0000-000000000091','S1','9111111111'),
 ('30000000-0000-0000-0000-000000000092','20000000-0000-0000-0000-000000000091','S2','9111111111'),
 ('30000000-0000-0000-0000-000000000093','20000000-0000-0000-0000-000000000091','S3','9111111111'),
 ('30000000-0000-0000-0000-000000000094','20000000-0000-0000-0000-000000000091','S4','9111111111'),
 ('30000000-0000-0000-0000-000000000095','20000000-0000-0000-0000-000000000092','S5','9111111111'),
 ('30000000-0000-0000-0000-000000000096','20000000-0000-0000-0000-000000000093','S6','9111111111');
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-000000000091','owner','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000092','staff','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000093','owner','10000000-0000-0000-0000-000000000093',false),
 ('00000000-0000-0000-0000-000000000094','student','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000095','staff','10000000-0000-0000-0000-000000000091',false);
insert into public.staff_permissions(user_id,org_id,branch_ids) values
 ('00000000-0000-0000-0000-000000000092','10000000-0000-0000-0000-000000000091',array['20000000-0000-0000-0000-000000000091'::uuid]),
 ('00000000-0000-0000-0000-000000000095','10000000-0000-0000-0000-000000000091',array[]::uuid[]);

set local role service_role;
insert into public.student_logins(student_id,user_id) values
 ('30000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000094'),
 ('30000000-0000-0000-0000-000000000092',null),('30000000-0000-0000-0000-000000000093',null),
 ('30000000-0000-0000-0000-000000000094',null),('30000000-0000-0000-0000-000000000095',null),
 ('30000000-0000-0000-0000-000000000096',null);

select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = 'my-secret-device-key'
  where student_id = '30000000-0000-0000-0000-000000000091'$q$) is not null, 'only a 64-hex hash, never the raw key');
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = upper(repeat('ab',32))
  where student_id = '30000000-0000-0000-0000-000000000091'$q$) is not null, 'hash is lower-case hex');

-- phone P: S1 + S2 fit (limit 2), S3 does not
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id in ('30000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000092')$q$) is null, '2 siblings on one phone');
select pg_temp.check((select device_bound_at is not null from public.student_logins where student_id = '30000000-0000-0000-0000-000000000091'), 'bound time set');
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id = '30000000-0000-0000-0000-000000000093'$q$) like 'LP_PHONE_FULL%', '3rd student blocked at limit 2');
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id in ('30000000-0000-0000-0000-000000000093','30000000-0000-0000-0000-000000000094')$q$) like 'LP_PHONE_FULL%', 'blocked in a multi-row update too');
-- other branch / other library on the same phone: own count
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id in ('30000000-0000-0000-0000-000000000095','30000000-0000-0000-0000-000000000096')$q$) is null, 'other branch / library count separately');
-- re-saving the same phone is no new binding
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64), pin_fail_count = 1
  where student_id = '30000000-0000-0000-0000-000000000091'$q$) is null, 'same phone again is fine');
-- owner raises the limit to 3 → S3 fits, S4 not
reset role;
update public.branches set students_per_phone = 3 where id = '20000000-0000-0000-0000-000000000091';
set local role service_role;
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id = '30000000-0000-0000-0000-000000000093'$q$) is null, 'limit 3 → 3rd student fits');
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id = '30000000-0000-0000-0000-000000000094'$q$) like 'LP_PHONE_FULL%', '4th never');
-- lowering does not unbind; recycle-bin students do not count
reset role;
update public.branches set students_per_phone = 1 where id = '20000000-0000-0000-0000-000000000091';
select pg_temp.check((select count(*) from public.student_logins where device_hash = repeat('a',64)
  and student_id in ('30000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000092','30000000-0000-0000-0000-000000000093')) = 3, 'lowering keeps bound phones');
update public.students set deleted_at = now() where id in ('30000000-0000-0000-0000-000000000092','30000000-0000-0000-0000-000000000093');
set local role service_role;
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id = '30000000-0000-0000-0000-000000000094'$q$) like 'LP_PHONE_FULL%', 'limit 1: S1 alone fills it');
update public.student_logins set device_hash = null where student_id = '30000000-0000-0000-0000-000000000091';
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('a',64)
  where student_id = '30000000-0000-0000-0000-000000000094'$q$) is null, 'reset phone frees the place; deleted students not counted');
-- owner reset / self move fields
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = repeat('b',64), phone_moved_at = now(), phone_changed_at = now()
  where student_id = '30000000-0000-0000-0000-000000000091'$q$) is null, 'Worker saves a move');
reset role;
update public.students set deleted_at = null where id in ('30000000-0000-0000-0000-000000000092','30000000-0000-0000-0000-000000000093');

-- browser roles still get nothing from student_logins
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
select pg_temp.check(pg_temp.err('select device_hash from public.student_logins') like 'permission denied%', 'owner cannot read hashes');
select pg_temp.check(pg_temp.err($q$update public.student_logins set device_hash = null$q$) like 'permission denied%', 'owner cannot unbind directly');

-- lp_student_phones: owner A, A1 → S2,S3,S4 share phone a (S1 moved to b, alone)
select pg_temp.check((select count(*) from public.lp_student_phones('20000000-0000-0000-0000-000000000091')) = 4, 'owner sees 4 rows');
select pg_temp.check((select not shared_phone and phone_changed_at is not null from public.lp_student_phones('20000000-0000-0000-0000-000000000091')
  where student_id = '30000000-0000-0000-0000-000000000091'), 'S1: own phone, changed date');
select pg_temp.check((select bool_and(shared_phone) from public.lp_student_phones('20000000-0000-0000-0000-000000000091')
  where student_id <> '30000000-0000-0000-0000-000000000091'), 'S2-S4: shared phone');
select pg_temp.check((select count(*) from public.lp_student_phones('20000000-0000-0000-0000-000000000092')) = 1
  and (select not shared_phone from public.lp_student_phones('20000000-0000-0000-0000-000000000092')), 'A2: same phone but other branch = not shared');
select pg_temp.check(not exists(select 1 from information_schema.routines r
  join information_schema.parameters p on p.specific_name = r.specific_name
  where r.routine_name = 'lp_student_phones' and p.parameter_name ilike '%hash%'), 'no hash in output');
-- staff with branch: yes; staff without: no; other owner, student: no
select pg_temp.act_as('00000000-0000-0000-0000-000000000092');
select pg_temp.check(pg_temp.err($q$select * from public.lp_student_phones('20000000-0000-0000-0000-000000000091')$q$) is null, 'staff of A1 ok');
select pg_temp.check(pg_temp.err($q$select * from public.lp_student_phones('20000000-0000-0000-0000-000000000092')$q$) like 'LP_FORBIDDEN%', 'staff not on A2');
select pg_temp.act_as('00000000-0000-0000-0000-000000000095');
select pg_temp.check(pg_temp.err($q$select * from public.lp_student_phones('20000000-0000-0000-0000-000000000091')$q$) like 'LP_FORBIDDEN%', 'staff without branch');
select pg_temp.act_as('00000000-0000-0000-0000-000000000093');
select pg_temp.check(pg_temp.err($q$select * from public.lp_student_phones('20000000-0000-0000-0000-000000000091')$q$) like 'LP_FORBIDDEN%', 'other library owner');
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
select pg_temp.check(pg_temp.err($q$select * from public.lp_student_phones('20000000-0000-0000-0000-000000000091')$q$) like 'LP_FORBIDDEN%', 'student cannot');
-- owner can change the setting, staff / student cannot
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
update public.branches set students_per_phone = 2 where id = '20000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.check((select students_per_phone from public.branches where id = '20000000-0000-0000-0000-000000000091') = 2, 'owner changes the setting');
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
update public.branches set students_per_phone = 3 where id = '20000000-0000-0000-0000-000000000091';
reset role;
select pg_temp.check((select students_per_phone from public.branches where id = '20000000-0000-0000-0000-000000000091') = 2, 'student cannot change it');
reset role;
set local role anon;
select pg_temp.check(pg_temp.err($q$select * from public.lp_student_phones('20000000-0000-0000-0000-000000000091')$q$) like 'permission denied%', 'anon cannot');
reset role;
select 'STUDENT DEVICE TESTS PASSED';
rollback;
