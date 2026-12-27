-- 27 Dec: Super Admin follow-up notes, library activity (inactive alert) and live updates.
-- Safe to run again. Run in Supabase SQL Editor, then: NOTIFY pgrst, 'reload schema';

-- 1. One short follow-up note per library ("15 ko call karna"). Super Admin only:
--    owners never see it, so it lives outside organizations.
create table if not exists public.library_notes (
  org_id       uuid primary key references public.organizations(id) on delete cascade,
  note         text not null default '' check (char_length(note) <= 300),
  follow_up_on date,
  updated_at   timestamptz not null default now()
);
alter table public.library_notes enable row level security;
drop policy if exists super_admin_all on public.library_notes;
create policy super_admin_all on public.library_notes for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
grant select, insert, update, delete on public.library_notes to authenticated;

-- 2. Last new student and last fee entry per library, in one cheap call.
create index if not exists students_branch_created_idx on public.students(branch_id, created_at);
create index if not exists payments_branch_created_idx on public.payments(branch_id, created_at);

drop function if exists public.lp_library_activity();
create function public.lp_library_activity()
returns table(org_id uuid, created_at timestamptz, plan_expiry date, suspended boolean,
              last_student_at timestamptz, last_payment_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'LP_NOT_ALLOWED'; end if;
  return query
    select o.id, o.created_at, o.plan_expiry, o.suspended,
      (select max(s.created_at) from public.students s join public.branches b on b.id = s.branch_id
        where b.org_id = o.id),
      (select max(p.created_at) from public.payments p join public.branches b on b.id = p.branch_id
        where b.org_id = o.id)
    from public.organizations o
    where to_jsonb(o) ->> 'deleted_at' is null;
end $$;
revoke all on function public.lp_library_activity() from public, anon;
grant execute on function public.lp_library_activity() to authenticated;

-- 3. Live updates: the app listens for changes (RLS still decides who gets which row),
--    so screens refresh the moment something changes instead of re-asking every few minutes.
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['organizations','payment_requests','plan_history','students','payments','bookings','expenses']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
