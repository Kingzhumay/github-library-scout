-- Step 8.1b checks (31 Dec 2026). Run from the repo root on a throwaway database AFTER all
-- migrations:  psql -v ON_ERROR_STOP=1 -f supabase/tests/student_rls.test.sql
-- Ends with "STUDENT RLS TESTS PASSED". Everything is rolled back.
begin;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok,false) then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function pg_temp.err(q text) returns text language plpgsql as $$
begin begin execute q; exception when others then return sqlerrm; end; return null; end $$;
create or replace function pg_temp.act_as(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text,''), true); end $$;
create or replace function pg_temp.n(q text) returns bigint language plpgsql as $$
declare c bigint; begin execute 'select count(*) from (' || q || ') x' into c; return c; end $$;

-- the migration runs twice without error
\i supabase/migrations/20261231100000_student_rls.sql
\i supabase/migrations/20261231100000_student_rls.sql

-- 91 owner A, 92 staff A (seats on), 93 owner B, 94 student Ravi (A), 95 student Rani (A, sibling),
-- 96 student Sonu (B), 97 staff A2 (seats off), 98 super admin, 99 student whose row is in the recycle bin
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000000' || x)::uuid
  from unnest(array['91','92','93','94','95','96','97','98','99']) x;
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values
 ('10000000-0000-0000-0000-000000000091','Org A','Asha','9000000091',(select id from plans where name='Basic'), lp_today()+10),
 ('10000000-0000-0000-0000-000000000093','Org B','Bharat','9000000093',(select id from plans where name='Basic'), lp_today()+10);
insert into public.branches(id,org_id,name) values
 ('20000000-0000-0000-0000-000000000091','10000000-0000-0000-0000-000000000091','Main A'),
 ('20000000-0000-0000-0000-000000000093','10000000-0000-0000-0000-000000000093','Main B');
insert into public.shifts(branch_id,name,start_time,end_time,bit) values
 ('20000000-0000-0000-0000-000000000091','Morning','06:00','12:00',1),
 ('20000000-0000-0000-0000-000000000091','Evening','12:00','20:00',2);
insert into public.seats(id,branch_id,seat_no) values
 ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000091','1'),
 ('40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000091','2'),
 ('40000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000091','3'),
 ('40000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000093','1');
insert into public.students(id,branch_id,name,phone,address) values
 ('30000000-0000-0000-0000-000000000094','20000000-0000-0000-0000-000000000091','Ravi','9111111111','Ravi home'),
 ('30000000-0000-0000-0000-000000000095','20000000-0000-0000-0000-000000000091','Rani','9111111111','Rani home'),
 ('30000000-0000-0000-0000-000000000096','20000000-0000-0000-0000-000000000093','Sonu','9222222222','Sonu home'),
 ('30000000-0000-0000-0000-000000000097','20000000-0000-0000-0000-000000000091','Owner-only','9333333333','x'),
 ('30000000-0000-0000-0000-000000000099','20000000-0000-0000-0000-000000000091','Binned','9444444444','y');
update public.students set deleted_at = now() where id = '30000000-0000-0000-0000-000000000099';
insert into public.profiles(user_id,role,org_id,must_change_password) values
 ('00000000-0000-0000-0000-000000000091','owner','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000092','staff','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000093','owner','10000000-0000-0000-0000-000000000093',false),
 ('00000000-0000-0000-0000-000000000094','student','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000095','student','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000096','student','10000000-0000-0000-0000-000000000093',false),
 ('00000000-0000-0000-0000-000000000097','staff','10000000-0000-0000-0000-000000000091',false),
 ('00000000-0000-0000-0000-000000000098','super_admin',null,false),
 ('00000000-0000-0000-0000-000000000099','student','10000000-0000-0000-0000-000000000091',false);
insert into public.staff_permissions(user_id,org_id,branch_ids,can_view_seats,can_add_students) values
 ('00000000-0000-0000-0000-000000000092','10000000-0000-0000-0000-000000000091',array['20000000-0000-0000-0000-000000000091'::uuid],true,true),
 ('00000000-0000-0000-0000-000000000097','10000000-0000-0000-0000-000000000091',array['20000000-0000-0000-0000-000000000091'::uuid],false,false);
insert into public.student_logins(student_id,user_id,pin_check) values
 ('30000000-0000-0000-0000-000000000094','00000000-0000-0000-0000-000000000094',repeat('a',64)),
 ('30000000-0000-0000-0000-000000000095','00000000-0000-0000-0000-000000000095',repeat('b',64)),
 ('30000000-0000-0000-0000-000000000096','00000000-0000-0000-0000-000000000096',repeat('c',64)),
 ('30000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000099',repeat('d',64));
-- Ravi: seat 1 morning; Rani: seat 2 full day; Owner-only: seat 1 evening; old ended booking on seat 3
insert into public.bookings(id,branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date,fee,status) values
 ('50000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000094','40000000-0000-0000-0000-000000000001','regular',1,lp_today()-5,lp_today()+25,500,'active'),
 ('50000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000095','40000000-0000-0000-0000-000000000002','regular',3,lp_today()-5,lp_today()+25,900,'active'),
 ('50000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000097','40000000-0000-0000-0000-000000000001','regular',2,lp_today(),lp_today()+30,500,'active'),
 ('50000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000097','40000000-0000-0000-0000-000000000003','regular',3,lp_today()-60,lp_today()-31,900,'active'),
 ('50000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000093','30000000-0000-0000-0000-000000000096','40000000-0000-0000-0000-000000000009','regular',1,lp_today()-5,lp_today()+25,700,'active');
insert into public.payments(branch_id,student_id,booking_id,amount,mode) values
 ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000094','50000000-0000-0000-0000-000000000001',500,'cash'),
 ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000095','50000000-0000-0000-0000-000000000002',900,'upi'),
 ('20000000-0000-0000-0000-000000000093','30000000-0000-0000-0000-000000000096','50000000-0000-0000-0000-000000000009',700,'cash');
insert into public.library_announcements(org_id,title,message,expires_at) values
 ('10000000-0000-0000-0000-000000000091','A live','Hello A',null),
 ('10000000-0000-0000-0000-000000000091','A old','Old A',now() - interval '1 day'),
 ('10000000-0000-0000-0000-000000000093','B live','Hello B',null);
insert into public.announcements(id,title,message,status) values ('60000000-0000-0000-0000-000000000001','Platform','For owners','published');
insert into public.announcement_reads(announcement_id,org_id) values ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000091');
insert into public.plan_history(org_id,type,mode,amount,days,start_date,end_date) values
 ('10000000-0000-0000-0000-000000000091','paid','upi',999,30,lp_today()-20,lp_today()+10);
insert into public.offers(name,kind,value,start_date,end_date,active) values ('New year','flat',100,lp_today()-1,lp_today()+5,true);
insert into public.audit_log(org_id,user_id,action,entity) values ('10000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000091','x','y');

-- ---------- helpers ----------
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
select pg_temp.check(public.my_org_id() is null, 'student: my_org_id() is null (old my_org_id-only rules closed)');
select pg_temp.check(public.my_student_org_id() = '10000000-0000-0000-0000-000000000091', 'student: my_student_org_id = own library');
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
select pg_temp.check(public.my_org_id() = '10000000-0000-0000-0000-000000000091', 'owner: my_org_id unchanged');
select pg_temp.check(public.my_student_org_id() is null, 'owner: no student org');
select pg_temp.act_as('00000000-0000-0000-0000-000000000092');
select pg_temp.check(public.my_org_id() = '10000000-0000-0000-0000-000000000091', 'staff: my_org_id unchanged');
select pg_temp.act_as('00000000-0000-0000-0000-000000000099');
select pg_temp.check(public.my_student_org_id() is null, 'student in recycle bin: no library');

-- ---------- student Ravi: only own rows ----------
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
select pg_temp.check(pg_temp.n('select id from public.students') = 1
  and (select name from public.students) = 'Ravi', 'student reads only own students row');
select pg_temp.check(pg_temp.n('select id from public.bookings') = 1
  and (select id from public.bookings) = '50000000-0000-0000-0000-000000000001', 'student reads only own booking');
select pg_temp.check(pg_temp.n('select id from public.payments') = 1
  and (select amount from public.payments) = 500, 'student reads only own payment');
select pg_temp.check(pg_temp.n('select id from public.library_announcements') = 1
  and (select title from public.library_announcements) = 'A live', 'student reads own library announcement, not expired, not other library');
select pg_temp.check(pg_temp.n('select id from public.refunds') = 0, 'no refunds');
select pg_temp.check(pg_temp.n('select booking_id from public.booking_freezes') = 0, 'no freezes');
select pg_temp.check(pg_temp.n('select id from public.seats') = 0, 'no seat rows (map via lp_seat_map only)');
select pg_temp.check(pg_temp.n('select id from public.shifts') = 0, 'no shift rows');
select pg_temp.check(pg_temp.n('select id from public.branches') = 0, 'no branch rows (UPI, wifi, fees)');
select pg_temp.check(pg_temp.n('select id from public.organizations') = 0, 'no organization row (owner phone, plan)');
select pg_temp.check(pg_temp.n('select id from public.plan_history') = 0, 'no subscription money');
select pg_temp.check(pg_temp.n('select id from public.announcements') = 0, 'no Super Admin → owner notices');
select pg_temp.check(pg_temp.n('select announcement_id from public.announcement_reads') = 0, 'no announcement reads');
select pg_temp.check(pg_temp.n('select id from public.plans') = 0, 'no platform plans');
select pg_temp.check(pg_temp.n('select id from public.offers') = 0, 'no platform offers');
select pg_temp.check(pg_temp.n('select id from public.audit_log') = 0, 'no audit log');
select pg_temp.check(pg_temp.n('select org_id from public.library_versions') = 0, 'no version rows');
select pg_temp.check(pg_temp.n('select id from public.expenses') = 0 and pg_temp.n('select id from public.fee_plans') = 0
  and pg_temp.n('select id from public.waitlist') = 0, 'no expenses / fee plans / waitlist');
select pg_temp.check(pg_temp.n('select user_id from public.staff_permissions') = 0, 'no staff permissions');
select pg_temp.check(pg_temp.n('select id from public.payment_requests') = 0 and pg_temp.n('select id from public.referral_rewards') = 0, 'no payment requests / referrals');
select pg_temp.check(pg_temp.n('select user_id from public.profiles') = 1, 'only own profile');
select pg_temp.check(pg_temp.n('select key from public.platform_settings') = (select count(*) from public.platform_settings where is_public),
  'public settings only (support number, app URL)');
select pg_temp.check(pg_temp.err($q$select public.lp_library_versions()$q$) like 'not your library%', 'versions RPC refused');
select pg_temp.check(pg_temp.err($q$select public.lp_library_versions('10000000-0000-0000-0000-000000000091')$q$) like 'not your library%', 'versions RPC for own library refused');
select pg_temp.check(pg_temp.n('select * from public.lp_my_referrals()') = 0, 'referrals RPC empty');

-- writes: nothing from the browser (Worker does student writes)
select pg_temp.check(pg_temp.err($q$update public.students set name = 'Hacked' where id = '30000000-0000-0000-0000-000000000094'$q$) is null
  and (select name from public.students where id = '30000000-0000-0000-0000-000000000094') = 'Ravi', 'student cannot edit own row');
select pg_temp.check(pg_temp.err($q$insert into public.students(branch_id,name,phone) values ('20000000-0000-0000-0000-000000000091','Fake','9000000000')$q$)
  like '%row-level security%', 'student cannot add a student');
select pg_temp.check(pg_temp.err($q$insert into public.bookings(branch_id,student_id,seat_id,kind,slot_mask,start_date,end_date) values
  ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000094','40000000-0000-0000-0000-000000000003','regular',1,lp_today(),lp_today()+30)$q$)
  like '%row-level security%', 'student cannot book from the browser');
select pg_temp.check(pg_temp.err($q$insert into public.payments(branch_id,student_id,amount,mode) values
  ('20000000-0000-0000-0000-000000000091','30000000-0000-0000-0000-000000000094',1,'cash')$q$) like '%row-level security%', 'student cannot add a payment');
select pg_temp.check(pg_temp.err($q$delete from public.payments$q$) is null, 'delete runs') ;
select pg_temp.check(pg_temp.err($q$update public.bookings set end_date = lp_today()+999$q$) is null, 'update runs');
select pg_temp.check(pg_temp.err($q$insert into public.library_announcements(org_id,title,message) values ('10000000-0000-0000-0000-000000000091','x','y')$q$)
  like '%row-level security%', 'student cannot post an announcement');
select pg_temp.check(pg_temp.err($q$insert into public.audit_log(org_id,user_id,action,entity) values
  ('10000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000094','x','y')$q$) like '%row-level security%', 'student cannot write audit log');
select pg_temp.check(pg_temp.err($q$insert into public.announcement_reads(announcement_id,org_id) values
  ('60000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000091')$q$) like '%row-level security%', 'student cannot mark owner notices read');
select pg_temp.check(pg_temp.err($q$update public.profiles set org_id = '10000000-0000-0000-0000-000000000093' where user_id = auth.uid()$q$)
  like 'LP_PROFILE_LOCKED%', 'student cannot move to another library');
reset role;
select pg_temp.check((select count(*) from public.payments) = 3, 'student delete removed nothing');
select pg_temp.check((select end_date from public.bookings where id = '50000000-0000-0000-0000-000000000001') = lp_today()+25, 'student update changed nothing');

-- ---------- sibling, other library, recycle bin ----------
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000095');
select pg_temp.check((select string_agg(name, ',') from public.students) = 'Rani', 'sibling (same phone) sees only own row');
select pg_temp.check((select string_agg(id::text, ',') from public.bookings) = '50000000-0000-0000-0000-000000000002', 'sibling sees only own booking');
select pg_temp.act_as('00000000-0000-0000-0000-000000000096');
select pg_temp.check((select string_agg(title, ',') from public.library_announcements) = 'B live', 'library B student sees only B announcement');
select pg_temp.check(pg_temp.n('select id from public.payments') = 1 and (select amount from public.payments) = 700, 'library B student own payment only');
select pg_temp.act_as('00000000-0000-0000-0000-000000000099');
select pg_temp.check(pg_temp.n('select id from public.students') = 0, 'student in recycle bin reads nothing');
select pg_temp.check(pg_temp.n('select id from public.library_announcements') = 0, 'student in recycle bin: no announcements');
reset role;

-- ---------- owner / staff / super admin unchanged ----------
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
select pg_temp.check(pg_temp.n('select id from public.students') = 4, 'owner A still reads all 4 own-library students (incl. bin)');
select pg_temp.check(pg_temp.n('select id from public.bookings') = 4 and pg_temp.n('select id from public.payments') = 2, 'owner A bookings / payments');
select pg_temp.check(pg_temp.n('select id from public.library_announcements') = 2, 'owner A sees live + expired announcements');
select pg_temp.check(pg_temp.n('select id from public.organizations') = 1 and pg_temp.n('select id from public.plan_history') = 1, 'owner A org + plan history');
select pg_temp.check(pg_temp.n('select id from public.announcements') = 1 and pg_temp.n('select announcement_id from public.announcement_reads') = 1, 'owner A platform notices');
select pg_temp.check(pg_temp.n('select id from public.plans') = 3 and pg_temp.n('select id from public.offers') = 1, 'owner A plans + offers');
select pg_temp.check(public.lp_library_versions() ? 'students', 'owner A versions RPC works');
select pg_temp.check(pg_temp.n('select user_id from public.profiles') = 6, 'owner A sees own-library profiles (owner, 2 staff, 3 students)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000092');
select pg_temp.check(pg_temp.n('select id from public.students') = 4 and pg_temp.n('select id from public.bookings') = 4, 'staff A unchanged');
select pg_temp.check(pg_temp.n('select id from public.library_announcements') = 1, 'staff A sees live announcement only (as before)');
select pg_temp.act_as('00000000-0000-0000-0000-000000000093');
select pg_temp.check(pg_temp.n('select id from public.students') = 1 and pg_temp.n('select id from public.organizations') = 1, 'owner B only own library');
select pg_temp.act_as('00000000-0000-0000-0000-000000000098');
select pg_temp.check(pg_temp.n('select id from public.students') = 5 and pg_temp.n('select id from public.organizations') = 2, 'super admin sees all');
reset role;

-- ---------- lp_seat_map: free / occupied per shift, no names ----------
set local role authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-000000000094');
create temp table m on commit drop as select public.lp_seat_map('20000000-0000-0000-0000-000000000091') j;
select pg_temp.check((select j->>'library_name' = 'Org A' and j->>'branch_name' = 'Main A' and jsonb_array_length(j->'shifts') = 2
  and jsonb_array_length(j->'seats') = 3 from m), 'student gets own library map: 2 shifts, 3 seats');
select pg_temp.check((select (s->>'taken')::int from m, jsonb_array_elements(j->'seats') s where s->>'seat_no' = '1') = 3,
  'seat 1 = morning (Ravi) + evening (other) taken');
select pg_temp.check((select (s->>'taken')::int from m, jsonb_array_elements(j->'seats') s where s->>'seat_no' = '2') = 3, 'seat 2 full day taken');
select pg_temp.check((select (s->>'taken')::int from m, jsonb_array_elements(j->'seats') s where s->>'seat_no' = '3') = 0,
  'seat 3 free (old booking ended last month)');
select pg_temp.check((select j::text !~* '(Ravi|Rani|Owner-only|9111111111|student|booking|fee|upi|phone)' from m),
  'map has no names, phones, student / booking ids, fees or UPI');
select pg_temp.check((select (select array_agg(k order by k) from jsonb_object_keys(s) k) = array['id','seat_no','taken']
  from m, jsonb_array_elements(j->'seats') s limit 1), 'seat entry = id, seat_no, taken only');
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000093')$q$) like 'LP_FORBIDDEN%', 'student cannot read another library map');
select pg_temp.act_as('00000000-0000-0000-0000-000000000099');
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000091')$q$) like 'LP_FORBIDDEN%', 'binned student: no map');
select pg_temp.act_as('00000000-0000-0000-0000-000000000091');
select pg_temp.check(jsonb_array_length(public.lp_seat_map('20000000-0000-0000-0000-000000000091')->'seats') = 3, 'owner gets own map');
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000093')$q$) like 'LP_FORBIDDEN%', 'owner A cannot read library B map');
select pg_temp.act_as('00000000-0000-0000-0000-000000000092');
select pg_temp.check(public.lp_seat_map('20000000-0000-0000-0000-000000000091') is not null, 'staff with seats right gets map');
select pg_temp.act_as('00000000-0000-0000-0000-000000000097');
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000091')$q$) like 'LP_FORBIDDEN%', 'staff without seats right refused');
select pg_temp.act_as('00000000-0000-0000-0000-000000000098');
select pg_temp.check(public.lp_seat_map('20000000-0000-0000-0000-000000000093') is not null, 'super admin any map');
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-0000000000ff')$q$) like 'LP_NOT_FOUND%', 'unknown branch');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000aa');
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000091')$q$) like 'LP_FORBIDDEN%', 'signed-in user with no profile refused');
select pg_temp.check(pg_temp.n('select id from public.students') = 0 and pg_temp.n('select id from public.plans') = 3, 'no-profile user: no students (plans as before)');
reset role;
set local role service_role;
select pg_temp.act_as(null);
select pg_temp.check(jsonb_array_length(public.lp_seat_map('20000000-0000-0000-0000-000000000093')->'seats') = 1, 'Worker (service key) gets any map (public map, 9.1)');
reset role;
set local role anon;
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000091')$q$) like 'permission denied%', 'anon cannot call the map');
select pg_temp.check(pg_temp.err($q$select public.my_student_org_id()$q$) like 'permission denied%', 'anon cannot call my_student_org_id');
reset role;
-- library in recycle bin → no map
update public.organizations set deleted_at = now() where id = '10000000-0000-0000-0000-000000000093';
set local role service_role;
select pg_temp.check(pg_temp.err($q$select public.lp_seat_map('20000000-0000-0000-0000-000000000093')$q$) like 'LP_NOT_FOUND%', 'deleted library: no map');
reset role;

select 'STUDENT RLS TESTS PASSED';
rollback;
