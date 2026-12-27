-- 27 Dec: banner templates for announcements + live updates for announcements and waitlist.
-- Safe to run more than once. Old announcements keep banner = null (plain card).

alter table public.announcements add column if not exists banner text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'announcements_banner_check') then
    alter table public.announcements add constraint announcements_banner_check
      check (banner is null or banner in ('classic','bold','collage','offer','doodle','plane'));
  end if;
end $$;

-- Waitlist: newest-first per branch for the seat-free list.
create index if not exists waitlist_branch_status_idx on public.waitlist (branch_id, status, created_at);

do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then return; end if;
  foreach t in array array['announcements','waitlist']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
