-- Step 13E-1: Referrals (fraud-safe), DB only.
-- Every library gets a referral code. A new library that came through a link gets
-- organizations.referred_by, which only the Super Admin / server (service role) can set,
-- only once, never to itself or to a library with the same phone number, and not after
-- the library has already paid. Setting it creates ONE referral_rewards row (₹100, pending).
-- The reward becomes "earned" only when the referred library's first PAID subscription
-- entry (plan_history type 'paid', amount > 0) is written by the Super Admin: verifying a
-- payment request, or Add library / Extend with a payment. Deleting that entry before the
-- reward is used puts it back to pending. The referrer uses earned rewards as a discount
-- on its own payment request (payment_requests.referral_discount, checked on insert and
-- again on verify); verify marks them used. Safe to run more than once.

-- 1. Referral code + referred_by on organizations ---------------------------------------
create or replace function public.lp_new_referral_code() returns text
language plpgsql volatile security definer set search_path = public as $$
declare abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1);
    end loop;
    exit when not exists (select 1 from public.organizations where referral_code = c);
  end loop;
  return c;
end $$;
revoke all on function public.lp_new_referral_code() from public;

alter table public.organizations add column if not exists referral_code text;
alter table public.organizations add column if not exists referred_by uuid;
alter table public.organizations add column if not exists referred_at timestamptz;

update public.organizations set referral_code = public.lp_new_referral_code() where referral_code is null;
alter table public.organizations alter column referral_code set default public.lp_new_referral_code();
alter table public.organizations alter column referral_code set not null;
create unique index if not exists organizations_referral_code_key on public.organizations (referral_code);

alter table public.organizations drop constraint if exists organizations_referred_by_fkey;
alter table public.organizations add constraint organizations_referred_by_fkey
  foreign key (referred_by) references public.organizations(id) on delete set null;
alter table public.organizations drop constraint if exists organizations_referred_by_not_self;
alter table public.organizations add constraint organizations_referred_by_not_self
  check (referred_by is null or referred_by <> id);
create index if not exists organizations_referred_by_idx on public.organizations (referred_by) where referred_by is not null;

-- 2. Rewards ------------------------------------------------------------------------------
create table if not exists public.referral_rewards (
  id                uuid primary key default gen_random_uuid(),
  referrer_org_id   uuid not null references public.organizations(id) on delete cascade,
  referred_org_id   uuid not null unique references public.organizations(id) on delete cascade,
  amount            numeric(10,2) not null default 100 check (amount > 0),
  status            text not null default 'pending' check (status in ('pending','earned','used','void')),
  earned_at         timestamptz,
  earned_history_id uuid,   -- plan_history row that earned it (no FK on purpose, see trigger)
  used_request_id   uuid references public.payment_requests(id) on delete set null,
  used_at           timestamptz,
  created_at        timestamptz not null default now(),
  check (referrer_org_id <> referred_org_id)
);
create index if not exists referral_rewards_referrer_idx on public.referral_rewards (referrer_org_id, status);

alter table public.referral_rewards enable row level security;
drop policy if exists super_admin_all on public.referral_rewards;
create policy super_admin_all on public.referral_rewards for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists referral_owner_read on public.referral_rewards;
create policy referral_owner_read on public.referral_rewards for select to authenticated
  using (public.my_role() = 'owner' and referrer_org_id = public.my_org_id());
grant select, insert, update, delete on public.referral_rewards to authenticated;

-- 3. Guard: who can set referred_by, and when ----------------------------------------------
create or replace function public.lp_guard_referral() returns trigger
language plpgsql security definer set search_path = public as $$
declare ref public.organizations;
begin
  if tg_op = 'UPDATE' then
    if new.referral_code is distinct from old.referral_code
       and not (auth.uid() is null or public.is_super_admin()) then
      raise exception 'LP_NOT_ALLOWED';
    end if;
    if new.referred_by is not distinct from old.referred_by then
      new.referred_at := old.referred_at;
      return new;
    end if;
  end if;
  if new.referred_by is null then return new; end if;   -- e.g. referrer deleted (FK set null)
  if not (auth.uid() is null or public.is_super_admin()) then raise exception 'LP_NOT_ALLOWED'; end if;
  if tg_op = 'UPDATE' and (old.referred_by is not null
       or exists (select 1 from public.referral_rewards where referred_org_id = new.id)) then
    raise exception 'LP_REFERRAL_LOCKED';
  end if;
  if new.referred_by = new.id then raise exception 'LP_REFERRAL_SELF'; end if;
  select * into ref from public.organizations where id = new.referred_by;
  if not found or ref.deleted_at is not null then raise exception 'LP_REFERRAL_INVALID'; end if;
  if right(regexp_replace(coalesce(ref.phone,''), '\D', '', 'g'), 10)
     = right(regexp_replace(coalesce(new.phone,''), '\D', '', 'g'), 10) then
    raise exception 'LP_REFERRAL_SELF';
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.plan_history
       where org_id = new.id and type = 'paid' and amount > 0) then
    raise exception 'LP_REFERRAL_TOO_LATE';
  end if;
  new.referred_at := now();
  return new;
end $$;

drop trigger if exists lp_guard_referral on public.organizations;
create trigger lp_guard_referral before insert or update on public.organizations
  for each row execute function public.lp_guard_referral();

create or replace function public.lp_referral_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.referred_by is not null and (tg_op = 'INSERT' or old.referred_by is null) then
    insert into public.referral_rewards (referrer_org_id, referred_org_id)
      values (new.referred_by, new.id)
      on conflict (referred_org_id) do nothing;
  end if;
  return null;
end $$;

drop trigger if exists lp_referral_created on public.organizations;
create trigger lp_referral_created after insert or update of referred_by on public.organizations
  for each row execute function public.lp_referral_created();

-- 4. Earn on the first paid subscription entry; undo if that entry is deleted --------------
create or replace function public.lp_referral_earn() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.type = 'paid' and new.amount > 0 then
      update public.referral_rewards set status = 'earned', earned_at = now(), earned_history_id = new.id
        where referred_org_id = new.org_id and status = 'pending';
    end if;
  else
    update public.referral_rewards r set status = 'pending', earned_at = null, earned_history_id = null
      where r.earned_history_id = old.id and r.status = 'earned' and r.used_request_id is null;
    -- another paid entry still there? then it stays earned through that one
    update public.referral_rewards r set status = 'earned', earned_at = now(), earned_history_id = h.id
      from (select id from public.plan_history
             where org_id = old.org_id and type = 'paid' and amount > 0 and id <> old.id
             order by created_at limit 1) h
      where r.referred_org_id = old.org_id and r.status = 'pending';
  end if;
  return null;
end $$;

drop trigger if exists lp_referral_earn on public.plan_history;
create trigger lp_referral_earn after insert or delete on public.plan_history
  for each row execute function public.lp_referral_earn();

-- 5. Spend: referral discount on the owner's payment request --------------------------------
alter table public.payment_requests add column if not exists referral_discount numeric(10,2) not null default 0;
alter table public.payment_requests drop constraint if exists payment_requests_referral_discount_check;
alter table public.payment_requests add constraint payment_requests_referral_discount_check
  check (referral_discount >= 0 and discount + referral_discount <= list_amount);

-- ₹ of earned, unused rewards minus what other pending requests already claim.
create or replace function public.lp_referral_available(o uuid, skip_request uuid default null) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select sum(amount) from public.referral_rewards
                    where referrer_org_id = o and status = 'earned' and used_request_id is null), 0)
       - coalesce((select sum(referral_discount) from public.payment_requests
                    where org_id = o and status = 'pending' and referral_discount > 0
                      and (skip_request is null or id <> skip_request)), 0)
$$;
revoke all on function public.lp_referral_available(uuid, uuid) from public;
grant execute on function public.lp_referral_available(uuid, uuid) to authenticated;

create or replace function public.lp_check_referral_discount() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.referral_discount > 0
     and new.referral_discount > public.lp_referral_available(new.org_id, new.id) then
    raise exception 'LP_REFERRAL_DISCOUNT';
  end if;
  return new;
end $$;

drop trigger if exists lp_check_referral_discount on public.payment_requests;
create trigger lp_check_referral_discount before insert on public.payment_requests
  for each row execute function public.lp_check_referral_discount();

-- Verify (same as 13D-1) + marks the referrer's rewards used for referral_discount.
create or replace function public.lp_verify_payment_request(req uuid) returns date
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; o public.organizations; s date; e date;
        need numeric; rw record;
begin
  if not public.is_super_admin() then raise exception 'LP_NOT_ALLOWED'; end if;
  select * into r from public.payment_requests where id = req for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  if r.status <> 'pending' then raise exception 'LP_ALREADY_DECIDED'; end if;
  select * into o from public.organizations where id = r.org_id for update;

  need := r.referral_discount;
  if need > 0 then
    if need > public.lp_referral_available(r.org_id, r.id) then raise exception 'LP_REFERRAL_DISCOUNT'; end if;
    for rw in select id, amount from public.referral_rewards
               where referrer_org_id = r.org_id and status = 'earned' and used_request_id is null
               order by earned_at, created_at for update loop
      exit when need <= 0;
      update public.referral_rewards set status = 'used', used_request_id = r.id, used_at = now() where id = rw.id;
      need := need - rw.amount;
    end loop;
  end if;

  s := case when o.plan_expiry is not null and o.plan_expiry >= public.lp_today()
            then o.plan_expiry + 1 else public.lp_today() end;
  e := s + r.days - 1;
  update public.organizations set plan_expiry = e, plan_id = r.plan_id where id = r.org_id;
  insert into public.plan_history(org_id,type,days,amount,mode,note,start_date,end_date)
    values (r.org_id,'paid',r.days,r.amount_paid,'upi',
            'UTR ' || r.utr || case when r.referral_discount > 0
              then ' · referral −₹' || trim(to_char(r.referral_discount, 'FM999999990.##')) else '' end,
            s,e);
  if r.offer_id is not null then
    update public.offers set used_count = used_count + 1 where id = r.offer_id;
  end if;
  update public.payment_requests set status = 'verified', decided_at = now() where id = req;
  return e;
end $$;
revoke all on function public.lp_verify_payment_request(uuid) from public;
grant execute on function public.lp_verify_payment_request(uuid) to authenticated;

-- 6. Owner's "Mere referrals" list (owners can't read other libraries directly) ------------
create or replace function public.lp_my_referrals()
returns table (id uuid, library_name text, city text, joined_at timestamptz,
               status text, amount numeric, earned_at timestamptz, used_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.id, g.name, g.city, coalesce(g.referred_at, r.created_at), r.status, r.amount, r.earned_at, r.used_at
    from public.referral_rewards r join public.organizations g on g.id = r.referred_org_id
   where public.my_role() = 'owner' and r.referrer_org_id = public.my_org_id()
   order by r.created_at desc
$$;
revoke all on function public.lp_my_referrals() from public;
grant execute on function public.lp_my_referrals() to authenticated;
