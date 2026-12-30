-- Step 7.4d2 (31 Dec 2026): "kahan tak bheja" — save how far an announcement push has gone,
-- so a big library's phones can be sent in several fresh requests (7.4d3), ~120 phones each.
-- Why: Cloudflare allows max 32 Worker invocations per request (SELF calls count), so one
-- request sends max ~120 phones (7.4d1). The rest must go in new requests that know where to
-- continue. One announcement still reaches each phone only once.
--
-- push_total   phones counted when the push started (for "X of Y sent").
-- push_cursor  id (push_subscriptions.id) of the last phone handed out; next request starts
--              after it. Empty (null) + pushed_at set = all handed out (done).
--              pushed_at empty = not started yet.
-- Only the Worker (service key) moves these, through two service-key-only RPCs:
--   lp_ann_push_next(id, first, limit) → locks the row, hands out the next ≤120 phones in
--     push_subscriptions.id order, and moves the cursor in the same step, so two screens /
--     two taps can never get the same phones.
--   lp_ann_push_add_sent(id, n) → push_sent = push_sent + n (each part adds its own count).
-- Owners still cannot write any push field (guard trigger + insert policy).
-- Load: 1 call per ~120 phones (before: 1 read per 150 students + 1 per phone list).
-- Safe to run more than once. After running: NOTIFY pgrst, 'reload schema';

alter table public.library_announcements add column if not exists push_cursor uuid;
alter table public.library_announcements add column if not exists push_total int not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'library_announcements_push_total_check'
                 and conrelid = 'public.library_announcements'::regclass) then
    alter table public.library_announcements
      add constraint library_announcements_push_total_check check (push_total >= 0);
  end if;
end $$;

-- Owner insert: push fields must start empty (now also cursor and total).
drop policy if exists library_announcement_owner_insert on public.library_announcements;
create policy library_announcement_owner_insert on public.library_announcements for insert to authenticated
  with check (
    public.my_role() = 'owner' and org_id = public.my_org_id()
    and public.org_writable(org_id)
    and source = 'owner' and created_by = auth.uid()
    and pushed_at is null and push_sent = 0
    and push_cursor is null and push_total = 0
  );

-- Owner may change only the text and expiry (now also guards push_cursor / push_total).
create or replace function public.trg_library_announcement_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_super_admin() or auth.uid() is null then return new; end if;  -- Super Admin / service key
  if new.org_id is distinct from old.org_id
     or new.source is distinct from old.source
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.pushed_at is distinct from old.pushed_at
     or new.push_sent is distinct from old.push_sent
     or new.push_cursor is distinct from old.push_cursor
     or new.push_total is distinct from old.push_total then
    raise exception 'only title, message and expiry can change' using errcode = '42501';
  end if;
  return new;
end $$;

-- Hand out the next phones of this announcement's library students (service key only).
-- p_first = true : the owner's "Send" tap. Starts the push (pushed_at, push_total).
--                  Already started → error LP_ANN_ALREADY_SENT.
-- p_first = false: a later part. Not started → LP_ANN_NOT_STARTED; done → done = true, no phones.
-- Returns {"targets":[{id,endpoint,p256dh,auth}], "more":bool, "done":bool, "total":int}.
-- Students = profiles with role 'student' (Step 8); until then this hands out 0 phones.
create or replace function public.lp_ann_push_next(p_ann uuid, p_first boolean, p_limit int default 120)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  a public.library_announcements%rowtype;
  lim int := least(greatest(coalesce(p_limit, 120), 1), 120);
  after_id uuid;
  picked jsonb;
  n int;
  more boolean;
  last_id uuid;
begin
  select * into a from public.library_announcements where id = p_ann for update;
  if not found then raise exception 'LP_NOT_FOUND' using errcode = 'P0002'; end if;

  if p_first then
    if a.pushed_at is not null then raise exception 'LP_ANN_ALREADY_SENT' using errcode = 'P0001'; end if;
    after_id := null;
    select count(*) into a.push_total
      from public.push_subscriptions ps
      join public.profiles p on p.user_id = ps.user_id
     where p.org_id = a.org_id and p.role::text = 'student';
    a.pushed_at := now();
  else
    if a.pushed_at is null then raise exception 'LP_ANN_NOT_STARTED' using errcode = 'P0001'; end if;
    if a.push_cursor is null then
      return jsonb_build_object('targets', '[]'::jsonb, 'more', false, 'done', true, 'total', a.push_total);
    end if;
    after_id := a.push_cursor;
  end if;

  with t as (
    select ps.id, ps.endpoint, ps.p256dh, ps.auth
      from public.push_subscriptions ps
      join public.profiles p on p.user_id = ps.user_id
     where p.org_id = a.org_id and p.role::text = 'student'
       and (after_id is null or ps.id > after_id)
     order by ps.id
     limit lim + 1
  ), r as (select t.*, row_number() over (order by t.id) as rn from t)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)
                            order by id) filter (where rn <= lim), '[]'::jsonb),
         count(*)::int,
         max(id::text) filter (where rn <= lim)::uuid
    into picked, n, last_id
    from r;

  more := n > lim;
  update public.library_announcements
     set pushed_at = a.pushed_at,
         push_total = a.push_total,
         push_cursor = case when more then last_id else null end
   where id = a.id;

  return jsonb_build_object('targets', picked, 'more', more, 'done', not more, 'total', a.push_total);
end $$;

revoke all on function public.lp_ann_push_next(uuid, boolean, int) from public, anon, authenticated;
grant execute on function public.lp_ann_push_next(uuid, boolean, int) to service_role;

-- Each part adds the phones it reached (service key only).
create or replace function public.lp_ann_push_add_sent(p_ann uuid, p_sent int)
returns void
language sql security definer set search_path = public as $$
  update public.library_announcements
     set push_sent = push_sent + greatest(coalesce(p_sent, 0), 0)
   where id = p_ann and pushed_at is not null;
$$;

revoke all on function public.lp_ann_push_add_sent(uuid, int) from public, anon, authenticated;
grant execute on function public.lp_ann_push_add_sent(uuid, int) to service_role;

notify pgrst, 'reload schema';
