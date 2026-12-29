-- Step 6.1 (29 Dec 2026): version counters for load saving.
--
-- One small row per library + list: library_versions(org_id, table_name, version).
-- Every insert / update / delete on a business table adds 1 to that library's
-- version for that list (once per SQL statement, not once per row, so a big
-- restore or purge is still one bump per library). The app (Step 6.2) keeps the
-- list on the phone with its version and calls lp_library_versions() (~0.3 KB,
-- straight to Supabase, not through the Worker). Same number = use the phone copy.
--
-- Lists tracked (table_name): students, bookings, payments, seats, shifts,
-- fee_plans, expenses, waitlist. `refunds` rows bump "payments" (Fees screens
-- show money in and refunds together). Freezes change bookings.end_date through
-- their own trigger, so they already bump "bookings". Attendance is added in Step 10.
--
-- Nobody can write library_versions directly: only these triggers (security definer).
-- Owner / staff read only their own library; Super Admin reads all.
-- Safe to run more than once. After running: NOTIFY pgrst, 'reload schema';

create table if not exists public.library_versions (
  org_id     uuid not null references public.organizations(id) on delete cascade,
  table_name text not null check (table_name in
    ('students','bookings','payments','seats','shifts','fee_plans','expenses','waitlist')),
  version    bigint not null default 0 check (version >= 0),
  updated_at timestamptz not null default now(),
  primary key (org_id, table_name)
);

alter table public.library_versions enable row level security;

drop policy if exists library_versions_read on public.library_versions;
create policy library_versions_read on public.library_versions
  for select to authenticated
  using (public.is_super_admin() or org_id = public.my_org_id());

revoke insert, update, delete, truncate on public.library_versions from anon, authenticated;
revoke all on public.library_versions from anon;
grant select on public.library_versions to authenticated;

-- +1 for every library that owns one of these branches. Sorted by org so two
-- statements touching the same libraries always lock rows in the same order.
create or replace function public.lp_bump_versions(p_table text, p_branch_ids uuid[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_branch_ids is null or cardinality(p_branch_ids) = 0 then return; end if;
  insert into public.library_versions as lv (org_id, table_name, version, updated_at)
  select distinct b.org_id, p_table, 1, now()
  from public.branches b
  join public.organizations o on o.id = b.org_id   -- library being deleted forever → skip
  where b.id = any(p_branch_ids)
  order by b.org_id
  on conflict (org_id, table_name)
  do update set version = lv.version + 1, updated_at = now();
end $$;

revoke all on function public.lp_bump_versions(text, uuid[]) from public, anon, authenticated;

-- Statement trigger. TG_ARGV[0] = list name. Reads branch_id from the changed rows
-- (old and new, so moving a row to another branch bumps both libraries).
create or replace function public.trg_lp_version() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if TG_OP = 'INSERT' then
    select array_agg(distinct branch_id) into ids from lp_new_rows;
  elsif TG_OP = 'DELETE' then
    select array_agg(distinct branch_id) into ids from lp_old_rows;
  else
    select array_agg(distinct x) into ids from (
      select branch_id as x from lp_new_rows union select branch_id from lp_old_rows) s;
  end if;
  perform public.lp_bump_versions(TG_ARGV[0], ids);
  return null;
end $$;

revoke all on function public.trg_lp_version() from public, anon, authenticated;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('students','students'), ('bookings','bookings'), ('payments','payments'),
      ('refunds','payments'), ('seats','seats'), ('shifts','shifts'),
      ('fee_plans','fee_plans'), ('expenses','expenses'), ('waitlist','waitlist')
    ) v(tbl, list)
  loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;
    execute format('drop trigger if exists lp_version_ins on public.%I', r.tbl);
    execute format('drop trigger if exists lp_version_upd on public.%I', r.tbl);
    execute format('drop trigger if exists lp_version_del on public.%I', r.tbl);
    execute format('create trigger lp_version_ins after insert on public.%I
      referencing new table as lp_new_rows for each statement
      execute function public.trg_lp_version(%L)', r.tbl, r.list);
    execute format('create trigger lp_version_upd after update on public.%I
      referencing old table as lp_old_rows new table as lp_new_rows for each statement
      execute function public.trg_lp_version(%L)', r.tbl, r.list);
    execute format('create trigger lp_version_del after delete on public.%I
      referencing old table as lp_old_rows for each statement
      execute function public.trg_lp_version(%L)', r.tbl, r.list);
  end loop;
end $$;

-- The one call the app makes: all list versions of one library as a small JSON,
-- e.g. {"students":12,"bookings":40,...}. Missing row = 0.
-- p_org null = my own library. Super Admin may ask for any library.
create or replace function public.lp_library_versions(p_org uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o uuid := coalesce(p_org, public.my_org_id());
  out jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if o is null or not (public.is_super_admin() or o = public.my_org_id()) then
    raise exception 'not your library' using errcode = '42501';
  end if;
  select jsonb_object_agg(t.name, coalesce(lv.version, 0)) into out
  from unnest(array['students','bookings','payments','seats','shifts','fee_plans','expenses','waitlist']) t(name)
  left join public.library_versions lv on lv.org_id = o and lv.table_name = t.name;
  return out;
end $$;

revoke all on function public.lp_library_versions(uuid) from public, anon;
grant execute on function public.lp_library_versions(uuid) to authenticated;
