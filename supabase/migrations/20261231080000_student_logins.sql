-- =====================================================================
-- Step 8.1a (31 Dec 2026) — student login foundation (database only)
-- * app_role gets 'student' (Step 8: students get their own login).
-- * public.student_logins: one row per student = the login's secret fields
--   (pin_check, session_version, PIN lock). Kept OUT of public.students on
--   purpose: owner / staff can read and edit students rows from the browser,
--   and the 14A backup reads students with select *. Here RLS is on with NO
--   policy and browser roles have no grant → only the Worker (service key)
--   reads or writes it. Owner reset / lock clear go through the Worker (8.3–8.5).
-- * my_student_id() / is_student(): helpers for the student RLS in 8.1b.
-- Idempotent: safe to run twice. Run in the Supabase SQL Editor, then
--   NOTIFY pgrst, 'reload schema';
-- Note: the new enum value is never used as a literal in this file
-- ('student' is compared as text), so the whole file can run in one transaction.
-- =====================================================================

alter type public.app_role add value if not exists 'student';

create table if not exists public.student_logins (
  student_id       uuid primary key references public.students(id) on delete cascade,
  -- auth user s-<student_id>@students.librarypro.app, created on first booking approval (9.3)
  user_id          uuid unique references auth.users(id) on delete set null,
  -- HMAC(STUDENT_PIN_CHECK_KEY, student_id + PIN), checked by the Worker at check-in / check-out
  pin_check        text check (pin_check is null or char_length(pin_check) between 32 and 128),
  pin_set_at       timestamptz,
  -- +1 on owner PIN / phone reset or phone move → every older login stops at once (8.5)
  session_version  int not null default 0 check (session_version >= 0),
  -- PIN lock (8.3): wrong tries since the last correct PIN, lock end saved server-side
  pin_fail_count   int not null default 0 check (pin_fail_count between 0 and 1000),
  pin_locked_until timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.student_logins enable row level security;
revoke all on table public.student_logins from public, anon, authenticated;
grant select, insert, update, delete on table public.student_logins to service_role;

create or replace function public.trg_student_logins_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  -- session_version only goes up (an old login must never come back)
  if new.session_version < old.session_version then
    raise exception 'LP_SESSION_VERSION_DOWN: session_version can only go up';
  end if;
  return new;
end $$;
drop trigger if exists student_logins_touch on public.student_logins;
create trigger student_logins_touch before update on public.student_logins
  for each row execute function public.trg_student_logins_touch();

-- The signed-in student's own students.id (null for everyone else).
create or replace function public.my_student_id() returns uuid
language sql stable security definer set search_path = public as $$
  select sl.student_id
    from public.student_logins sl
    join public.profiles p on p.user_id = sl.user_id
   where sl.user_id = auth.uid() and p.role::text = 'student'
$$;

create or replace function public.is_student() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role::text = 'student' from public.profiles where user_id = auth.uid()), false)
$$;

revoke all on function public.my_student_id() from public, anon;
revoke all on function public.is_student() from public, anon;
grant execute on function public.my_student_id() to authenticated, service_role;
grant execute on function public.is_student() to authenticated, service_role;
