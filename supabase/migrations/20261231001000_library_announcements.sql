-- Step 7.4a (31 Dec 2026): owner → student library announcements (table + RLS + version).
--
-- One row = one announcement from a library to its own students. Spec (Step 7):
-- "Every push is also saved as an announcement", so people who missed the push
-- still see it in the app. The owner screen (7.4b) writes here; the push on the
-- owner's "Send" (7.4c) sends it in chunks of 4 and fills pushed_at / push_sent.
--
-- source  'owner' = written by the owner | 'auto' = automatic message (holiday,
--         reminders) saved by the Worker with the service key (later steps).
-- Who can read: members of that library only (owner, staff, and students once
--   Step 8 gives them a profile with org_id). Expired rows: only the owner sees them.
-- Who can write: the owner of that library (plan lock applies), Super Admin all.
--   Staff and students can never write.
-- Load: students load the list with the Step 6 version check, list name
--   'announcements' in library_versions / lp_library_versions(). No Realtime, no polling.
-- Safe to run more than once. After running: NOTIFY pgrst, 'reload schema';

create table if not exists public.library_announcements (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  title       text not null check (char_length(btrim(title)) between 1 and 80),
  message     text not null check (char_length(btrim(message)) between 1 and 1000),
  source      text not null default 'owner' check (source in ('owner','auto')),
  created_by  uuid default auth.uid(),
  expires_at  timestamptz,
  pushed_at   timestamptz,
  push_sent   int not null default 0 check (push_sent >= 0),
  created_at  timestamptz not null default now()
);

create index if not exists library_announcements_org_created_idx
  on public.library_announcements (org_id, created_at desc);

alter table public.library_announcements enable row level security;

drop policy if exists super_admin_all on public.library_announcements;
create policy super_admin_all on public.library_announcements for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

drop policy if exists library_announcement_read on public.library_announcements;
create policy library_announcement_read on public.library_announcements for select to authenticated
  using (
    org_id = public.my_org_id()
    and (expires_at is null or expires_at > now() or public.my_role() = 'owner')
  );

drop policy if exists library_announcement_owner_insert on public.library_announcements;
create policy library_announcement_owner_insert on public.library_announcements for insert to authenticated
  with check (
    public.my_role() = 'owner' and org_id = public.my_org_id()
    and public.org_writable(org_id)
    and source = 'owner' and created_by = auth.uid()
    and pushed_at is null and push_sent = 0
  );

drop policy if exists library_announcement_owner_update on public.library_announcements;
create policy library_announcement_owner_update on public.library_announcements for update to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id())
  with check (public.my_role() = 'owner' and org_id = public.my_org_id() and public.org_writable(org_id));

drop policy if exists library_announcement_owner_delete on public.library_announcements;
create policy library_announcement_owner_delete on public.library_announcements for delete to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id());

revoke all on public.library_announcements from anon;
revoke truncate on public.library_announcements from authenticated;
grant select, insert, update, delete on public.library_announcements to authenticated;

-- Owner may change only the text and expiry; who wrote it, the library, the source
-- and the push result stay as they were (the push result is set by the Worker in 7.4c).
create or replace function public.trg_library_announcement_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_super_admin() or auth.uid() is null then return new; end if;  -- Super Admin / service key
  if new.org_id is distinct from old.org_id
     or new.source is distinct from old.source
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.pushed_at is distinct from old.pushed_at
     or new.push_sent is distinct from old.push_sent then
    raise exception 'only title, message and expiry can change' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists library_announcement_guard on public.library_announcements;
create trigger library_announcement_guard before update on public.library_announcements
  for each row execute function public.trg_library_announcement_guard();

-- ---------- Version counter (Step 6) for the new list 'announcements' ----------
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'library_versions_table_name_check'
             and conrelid = 'public.library_versions'::regclass) then
    alter table public.library_versions drop constraint library_versions_table_name_check;
  end if;
  alter table public.library_versions add constraint library_versions_table_name_check
    check (table_name in ('students','bookings','payments','seats','shifts','fee_plans',
                          'expenses','waitlist','announcements'));
end $$;

-- Same as lp_bump_versions, but the rows carry org_id instead of branch_id.
create or replace function public.lp_bump_org_versions(p_table text, p_org_ids uuid[])
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_org_ids is null or cardinality(p_org_ids) = 0 then return; end if;
  insert into public.library_versions as lv (org_id, table_name, version, updated_at)
  select distinct o.id, p_table, 1, now()
  from public.organizations o                       -- library being deleted forever → skip
  where o.id = any(p_org_ids)
  order by o.id
  on conflict (org_id, table_name)
  do update set version = lv.version + 1, updated_at = now();
end $$;

revoke all on function public.lp_bump_org_versions(text, uuid[]) from public, anon, authenticated;

create or replace function public.trg_lp_version_org() returns trigger
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  if TG_OP = 'INSERT' then
    select array_agg(distinct org_id) into ids from lp_new_rows;
  elsif TG_OP = 'DELETE' then
    select array_agg(distinct org_id) into ids from lp_old_rows;
  else
    select array_agg(distinct x) into ids from (
      select org_id as x from lp_new_rows union select org_id from lp_old_rows) s;
  end if;
  perform public.lp_bump_org_versions(TG_ARGV[0], ids);
  return null;
end $$;

revoke all on function public.trg_lp_version_org() from public, anon, authenticated;

drop trigger if exists lp_version_ins on public.library_announcements;
drop trigger if exists lp_version_upd on public.library_announcements;
drop trigger if exists lp_version_del on public.library_announcements;
create trigger lp_version_ins after insert on public.library_announcements
  referencing new table as lp_new_rows for each statement
  execute function public.trg_lp_version_org('announcements');
create trigger lp_version_upd after update on public.library_announcements
  referencing old table as lp_old_rows new table as lp_new_rows for each statement
  execute function public.trg_lp_version_org('announcements');
create trigger lp_version_del after delete on public.library_announcements
  referencing old table as lp_old_rows for each statement
  execute function public.trg_lp_version_org('announcements');

-- lp_library_versions now also returns "announcements" (old app versions ignore extra keys).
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
  from unnest(array['students','bookings','payments','seats','shifts','fee_plans','expenses',
                    'waitlist','announcements']) t(name)
  left join public.library_versions lv on lv.org_id = o and lv.table_name = t.name;
  return out;
end $$;

revoke all on function public.lp_library_versions(uuid) from public, anon;
grant execute on function public.lp_library_versions(uuid) to authenticated;
