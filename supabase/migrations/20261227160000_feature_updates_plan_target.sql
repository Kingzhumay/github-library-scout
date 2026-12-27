-- 27 Dec: "What's new" feature updates + plan-wise targeting for every announcement.
-- Safe to run more than once. Existing announcements stay as they are
-- (kind = 'notice', status = 'published', plan_ids = '{}' = every plan).
--
-- kind       'notice' (normal announcement) | 'update' (What's new card with highlights)
-- status     'draft' (only Super Admin sees it) | 'published' | 'skipped' (release the
--            Super Admin chose not to send; kept so it is not offered again)
-- plan_ids   empty = all plans; otherwise only libraries on one of these plans.
--            New plans can be picked later by editing the announcement.
-- highlights update lines: [{ "type": "new"|"improved"|"fixed", "emoji": "✨",
--            "title": "...", "text": "..." }]
-- release_id id of the entry in src/lib/release-notes.ts this update came from.

alter table public.announcements add column if not exists kind text not null default 'notice';
alter table public.announcements add column if not exists status text not null default 'published';
alter table public.announcements add column if not exists plan_ids uuid[] not null default '{}';
alter table public.announcements add column if not exists highlights jsonb;
alter table public.announcements add column if not exists release_id text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'announcements_kind_check') then
    alter table public.announcements add constraint announcements_kind_check
      check (kind in ('notice','update'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'announcements_status_check') then
    alter table public.announcements add constraint announcements_status_check
      check (status in ('draft','published','skipped'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'announcements_highlights_check') then
    alter table public.announcements add constraint announcements_highlights_check
      check (highlights is null or (jsonb_typeof(highlights) = 'array' and jsonb_array_length(highlights) <= 20));
  end if;
end $$;

-- One row per release, so the same update can never be sent twice.
create unique index if not exists announcements_release_id_key
  on public.announcements (release_id) where release_id is not null;

-- Owners/staff: only published rows, only for their plan (empty plan_ids = all plans).
drop policy if exists announcement_read on public.announcements;
create policy announcement_read on public.announcements for select to authenticated using (
  status = 'published'
  and (expires_at is null or expires_at > now()) and public.my_org_id() is not null
  and (cardinality(plan_ids) = 0 or exists (select 1 from public.organizations o
        where o.id = public.my_org_id() and o.plan_id = any(announcements.plan_ids)))
  and (
    target = 'all'
    or (target = 'selected' and public.my_org_id() = any(org_ids))
    or (target = 'expired' and exists (select 1 from public.organizations o
          where o.id = public.my_org_id() and (o.plan_expiry is null or o.plan_expiry < public.lp_today())))
    or (target = 'trial' and (select ph.type from public.plan_history ph where ph.org_id = public.my_org_id()
          order by ph.start_date desc, ph.created_at desc limit 1) in ('free_trial','paid_trial'))
  ));

notify pgrst, 'reload schema';
