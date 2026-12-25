-- Step 13D-1: Offers + owner subscription payment requests (UPI + UTR).
-- Super Admin creates offers; owners see active ones on the Subscription page,
-- pay by UPI and submit amount + 12-digit UTR (a UTR can be used only once).
-- Super Admin verifies (extends expiry + writes an Income/plan_history row, atomically
-- via lp_verify_payment_request) or rejects with a reason. Safe to run more than once.

create table if not exists public.offers (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) between 1 and 80),
  kind       text not null check (kind in ('percent','flat')),
  value      numeric(10,2) not null check (value > 0),
  plan_ids   uuid[] not null default '{}',          -- empty = every plan
  start_date date not null,
  end_date   date not null,
  max_uses   int check (max_uses is null or max_uses > 0),
  used_count int not null default 0,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (kind <> 'percent' or value <= 100)
);

create table if not exists public.payment_requests (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  plan_id       uuid not null references public.plans(id),
  days          int  not null check (days between 1 and 1100),
  offer_id      uuid references public.offers(id) on delete set null,
  list_amount   numeric(10,2) not null check (list_amount >= 0),
  discount      numeric(10,2) not null default 0 check (discount >= 0),
  amount_paid   numeric(10,2) not null check (amount_paid > 0),
  utr           text not null unique check (utr ~ '^[0-9]{12}$'),
  status        text not null default 'pending' check (status in ('pending','verified','rejected')),
  reject_reason text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  decided_at    timestamptz
);
create index if not exists payment_requests_org_idx on public.payment_requests (org_id, created_at desc);
create index if not exists payment_requests_pending_idx on public.payment_requests (created_at) where status = 'pending';

alter table public.offers enable row level security;
alter table public.payment_requests enable row level security;

drop policy if exists super_admin_all on public.offers;
create policy super_admin_all on public.offers for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists offers_read_active on public.offers;
create policy offers_read_active on public.offers for select to authenticated
  using (active and public.lp_today() between start_date and end_date
         and (max_uses is null or used_count < max_uses));

drop policy if exists super_admin_all on public.payment_requests;
create policy super_admin_all on public.payment_requests for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists payreq_owner_read on public.payment_requests;
create policy payreq_owner_read on public.payment_requests for select to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id());
-- Owner may submit even when the plan has expired (that's when they renew),
-- but not for a deleted library. Only pending, own org, own user.
drop policy if exists payreq_owner_insert on public.payment_requests;
create policy payreq_owner_insert on public.payment_requests for insert to authenticated
  with check (public.my_role() = 'owner' and org_id = public.my_org_id()
              and status = 'pending' and created_by = auth.uid()
              and reject_reason is null and decided_at is null
              and exists (select 1 from public.organizations o where o.id = org_id and o.deleted_at is null));

grant select, insert, update, delete on public.offers, public.payment_requests to authenticated;

-- Verify: extend expiry by `days` (from the day after a running plan, else today),
-- set the plan, write plan_history (paid, UPI, amount paid), count the offer use.
create or replace function public.lp_verify_payment_request(req uuid) returns date
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; o public.organizations; s date; e date;
begin
  if not public.is_super_admin() then raise exception 'LP_NOT_ALLOWED'; end if;
  select * into r from public.payment_requests where id = req for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  if r.status <> 'pending' then raise exception 'LP_ALREADY_DECIDED'; end if;
  select * into o from public.organizations where id = r.org_id for update;
  s := case when o.plan_expiry is not null and o.plan_expiry >= public.lp_today()
            then o.plan_expiry + 1 else public.lp_today() end;
  e := s + r.days - 1;
  update public.organizations set plan_expiry = e, plan_id = r.plan_id where id = r.org_id;
  insert into public.plan_history(org_id,type,days,amount,mode,note,start_date,end_date)
    values (r.org_id,'paid',r.days,r.amount_paid,'upi','UTR ' || r.utr,s,e);
  if r.offer_id is not null then
    update public.offers set used_count = used_count + 1 where id = r.offer_id;
  end if;
  update public.payment_requests set status = 'verified', decided_at = now() where id = req;
  return e;
end $$;
revoke all on function public.lp_verify_payment_request(uuid) from public;
grant execute on function public.lp_verify_payment_request(uuid) to authenticated;
