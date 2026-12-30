-- Step 7.1 (plan/SPEC-v5.md → Step 7): web push. One row per login per phone/browser.
-- The phone saves its subscription through lp_save_push_subscription (checks the values,
-- moves a browser from an old login to the new one, keeps max 5 phones per login).
-- People read / delete only their own rows. The Worker sends pushes with the VAPID keys
-- (Worker secrets). Safe to run again.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (device_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) <= 1000),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,44}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_id),
  unique (endpoint)
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

drop policy if exists push_subscriptions_own_read on public.push_subscriptions;
create policy push_subscriptions_own_read on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());
drop policy if exists push_subscriptions_own_delete on public.push_subscriptions;
create policy push_subscriptions_own_delete on public.push_subscriptions
  for delete to authenticated using (user_id = auth.uid());

create or replace function public.lp_save_push_subscription(
  p_device text, p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if p_device is null or p_device !~ '^[A-Za-z0-9_-]{8,64}$'
     or p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) > 1000
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{80,100}$'
     or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{16,44}$' then
    raise exception 'bad push subscription' using errcode = '22023';
  end if;
  -- This browser now belongs to this login only (someone else logged in on the same phone).
  delete from push_subscriptions
   where endpoint = p_endpoint and not (user_id = uid and device_id = p_device);
  insert into push_subscriptions (user_id, device_id, endpoint, p256dh, auth, updated_at)
  values (uid, p_device, p_endpoint, p_p256dh, p_auth, clock_timestamp())
  on conflict (user_id, device_id) do update
    set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
        updated_at = clock_timestamp();
  -- Max 5 phones per login: the oldest goes.
  delete from push_subscriptions
   where user_id = uid
     and id not in (select id from push_subscriptions where user_id = uid
                    order by updated_at desc, id limit 5);
end $$;

revoke all on function public.lp_save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.lp_save_push_subscription(text, text, text, text) to authenticated;

notify pgrst, 'reload schema';
