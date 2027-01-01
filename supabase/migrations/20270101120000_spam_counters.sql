-- =====================================================================
-- Step 8.6b (1 Jan 2027) — booking spam counters + daily fake-attempt count
-- * branches.booking_requests_per_day (1–200, default 20): how many NEW
--   booking requests one library takes per IST day (spec Step 8). Owner
--   changes it in Library settings (existing branch_owner_update policy:
--   owner only; staff / students / anon can't).
-- * branch_daily_booking_requests: ONE row per library per IST day with a
--   count (never a row per request). lp_take_booking_request(branch) = +1 in
--   one call, only while count < limit (row lock → two requests at the same
--   moment can't both take the last place).
-- * student_daily_attempts: ONE row per student per IST day with a count of
--   wrong PINs / fake attempts (never a row per attempt).
--   lp_bump_student_attempt(student) = +1 in one call.
-- * Both tables + both functions: Worker (service key) only. No policy and
--   no browser grant → owner / staff / student / anon can't read or change.
-- * "1 pending booking per phone" needs no column: the Worker counts the
--   phone's pending requests when Step 9.2 adds booking requests.
-- Idempotent: safe to run twice.
-- Run in the Supabase SQL Editor, then  NOTIFY pgrst, 'reload schema';
-- =====================================================================

alter table public.branches add column if not exists booking_requests_per_day smallint not null default 20;
do $$ begin
  alter table public.branches add constraint branches_booking_requests_per_day_check
    check (booking_requests_per_day between 1 and 200);
exception when duplicate_object then null; end $$;
comment on column public.branches.booking_requests_per_day is
  'Step 8.6b: max new booking requests per library per IST day (default 20, owner changes).';

create table if not exists public.branch_daily_booking_requests (
  branch_id uuid not null references public.branches(id) on delete cascade,
  day       date not null default public.lp_today(),
  count     int  not null default 0 check (count between 0 and 100000),
  primary key (branch_id, day)
);
create index if not exists branch_daily_booking_requests_day_idx on public.branch_daily_booking_requests(day);
alter table public.branch_daily_booking_requests enable row level security;
revoke all on table public.branch_daily_booking_requests from public, anon, authenticated;
grant select, insert, update, delete on table public.branch_daily_booking_requests to service_role;

create table if not exists public.student_daily_attempts (
  student_id uuid not null references public.students(id) on delete cascade,
  branch_id  uuid not null references public.branches(id) on delete cascade,
  day        date not null default public.lp_today(),
  count      int  not null default 0 check (count between 0 and 100000),
  primary key (student_id, day)
);
create index if not exists student_daily_attempts_branch_day_idx on public.student_daily_attempts(branch_id, day);
create index if not exists student_daily_attempts_day_idx on public.student_daily_attempts(day);
alter table public.student_daily_attempts enable row level security;
revoke all on table public.student_daily_attempts from public, anon, authenticated;
grant select, insert, update, delete on table public.student_daily_attempts to service_role;

-- +1 new booking request for today, only while under the library's limit.
-- Returns ok = taken or not, used = today's count after this call, day_limit.
-- Unknown / deleted library → ok false, used 0, day_limit 0.
create or replace function public.lp_take_booking_request(p_branch uuid)
returns table(ok boolean, used int, day_limit int)
language plpgsql volatile security definer set search_path = public as $$
declare
  v_limit int;
  v_used  int;
begin
  select b.booking_requests_per_day into v_limit
    from public.branches b join public.organizations o on o.id = b.org_id
   where b.id = p_branch and o.deleted_at is null;
  if v_limit is null then
    return query select false, 0, 0; return;
  end if;
  insert into public.branch_daily_booking_requests as r (branch_id, day, count)
       values (p_branch, public.lp_today(), 1)
  on conflict (branch_id, day) do update set count = r.count + 1
       where r.count < v_limit
  returning r.count into v_used;
  if v_used is null then  -- limit reached: row exists, not changed
    select r.count into v_used from public.branch_daily_booking_requests r
     where r.branch_id = p_branch and r.day = public.lp_today();
    return query select false, v_used, v_limit; return;
  end if;
  return query select true, v_used, v_limit;
end $$;
revoke all on function public.lp_take_booking_request(uuid) from public, anon, authenticated;
grant execute on function public.lp_take_booking_request(uuid) to service_role;

-- +1 fake / wrong attempt for this student today. Returns today's count
-- (0 = student not found / in recycle bin, nothing saved).
create or replace function public.lp_bump_student_attempt(p_student uuid)
returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  v_branch uuid;
  v_count  int;
begin
  select s.branch_id into v_branch from public.students s
   where s.id = p_student and s.deleted_at is null;
  if v_branch is null then return 0; end if;
  insert into public.student_daily_attempts as a (student_id, branch_id, day, count)
       values (p_student, v_branch, public.lp_today(), 1)
  on conflict (student_id, day) do update set count = least(a.count + 1, 100000)
  returning a.count into v_count;
  return v_count;
end $$;
revoke all on function public.lp_bump_student_attempt(uuid) from public, anon, authenticated;
grant execute on function public.lp_bump_student_attempt(uuid) to service_role;
