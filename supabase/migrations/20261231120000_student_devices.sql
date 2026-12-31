-- =====================================================================
-- Step 8.4a (31 Dec 2026) — student phone binding (database only)
-- * branches.students_per_phone (1–3, default 2): how many students of this
--   library may share one phone (brothers / sisters). Owner edits it like the
--   other library settings (existing branch_owner_update policy).
-- * student_logins gets the phone fields. The phone keeps a random device key
--   (IndexedDB, 8.4b); the Worker saves ONLY its SHA-256 hash here.
--     device_hash       64 hex chars, never the key itself
--     device_bound_at   when this phone was bound
--     phone_moved_at    last time the student moved phone THEMSELVES
--                       (Worker allows one self move per 30 days, 8.4b)
--     phone_changed_at  last change after the first phone (self move or
--                       owner "Reset phone") → "Phone changed on <date>"
-- * Trigger: binding a phone that already has students_per_phone students of
--   the same branch → LP_PHONE_FULL (advisory lock per phone, so two logins at
--   the same moment can't both slip in). Lowering the setting later does not
--   unbind phones already bound; it applies to the next binding.
-- * lp_student_phones(branch): for the owner / staff student list, per student
--   only "shared phone" yes/no + phone_changed_at. Never the hash.
-- student_logins stays Worker-only (no browser grant, no policy).
-- Idempotent: safe to run twice. Needs 8.1a. Run in the Supabase SQL Editor,
--   then  NOTIFY pgrst, 'reload schema';
-- =====================================================================

alter table public.branches add column if not exists students_per_phone smallint not null default 2;
do $$ begin
  alter table public.branches add constraint branches_students_per_phone_check
    check (students_per_phone between 1 and 3);
exception when duplicate_object then null; end $$;

alter table public.student_logins add column if not exists device_hash text;
alter table public.student_logins add column if not exists device_bound_at timestamptz;
alter table public.student_logins add column if not exists phone_moved_at timestamptz;
alter table public.student_logins add column if not exists phone_changed_at timestamptz;
do $$ begin
  alter table public.student_logins add constraint student_logins_device_hash_check
    check (device_hash is null or device_hash ~ '^[0-9a-f]{64}$');
exception when duplicate_object then null; end $$;
create index if not exists student_logins_device_hash_idx
  on public.student_logins(device_hash) where device_hash is not null;

create or replace function public.trg_student_logins_phone_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  br uuid;
  lim int;
  used int;
begin
  if new.device_hash is null
     or (tg_op = 'UPDATE' and new.device_hash is not distinct from old.device_hash) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('lp_phone:' || new.device_hash, 0));
  select s.branch_id, b.students_per_phone into br, lim
    from public.students s join public.branches b on b.id = s.branch_id
   where s.id = new.student_id;
  select count(*) into used
    from public.student_logins sl join public.students s on s.id = sl.student_id
   where sl.device_hash = new.device_hash
     and sl.student_id <> new.student_id
     and s.branch_id = br
     and s.deleted_at is null;
  if used >= coalesce(lim, 2) then
    raise exception 'LP_PHONE_FULL: this phone already has % student(s) of this library', used;
  end if;
  new.device_bound_at := now();
  return new;
end $$;
revoke all on function public.trg_student_logins_phone_limit() from public, anon, authenticated;
drop trigger if exists student_logins_phone_limit on public.student_logins;
create trigger student_logins_phone_limit before insert or update of device_hash on public.student_logins
  for each row execute function public.trg_student_logins_phone_limit();

create or replace function public.lp_student_phones(p_branch uuid)
returns table (student_id uuid, shared_phone boolean, phone_changed_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.can_access_branch(p_branch) then
    raise exception 'LP_FORBIDDEN' using errcode = '42501';
  end if;
  return query
    select sl.student_id,
           coalesce(sl.device_hash is not null and exists (
             select 1 from public.student_logins o join public.students os on os.id = o.student_id
              where o.device_hash = sl.device_hash and o.student_id <> sl.student_id
                and os.branch_id = p_branch and os.deleted_at is null), false),
           sl.phone_changed_at
      from public.student_logins sl join public.students s on s.id = sl.student_id
     where s.branch_id = p_branch and s.deleted_at is null
       and (sl.device_hash is not null or sl.phone_changed_at is not null);
end $$;
revoke all on function public.lp_student_phones(uuid) from public, anon;
grant execute on function public.lp_student_phones(uuid) to authenticated, service_role;
