-- Library-made fee plans (Plans & shifts page).
--   kind = 'monthly' → `months` long, `price` is the plan's full fee
--   kind = 'trial'   → paid trial, `days` long by default, `price` is the fee PER DAY
-- slot_mask (optional) = shifts the plan is for (OR of shift bits); null = any shift.
-- Bookings still store their own fee/dates, so editing or deleting a plan never
-- changes an existing booking. Safe to run more than once.

create table if not exists public.fee_plans (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branches(id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 40),
  kind        text not null default 'monthly' check (kind in ('monthly', 'trial')),
  months      int check (months between 1 and 24),
  days        int check (days between 1 and 60),
  price       numeric(10,2) not null default 0 check (price >= 0),
  locker_fee  numeric(10,2) not null default 0 check (locker_fee >= 0),
  slot_mask   int check (slot_mask between 1 and 15),
  active      boolean not null default true,
  sort        int not null default 0,
  created_at  timestamptz not null default now(),
  check ((kind = 'monthly' and months is not null) or (kind = 'trial' and days is not null))
);
create index if not exists fee_plans_branch_idx on public.fee_plans(branch_id, sort);

alter table public.fee_plans enable row level security;

drop policy if exists fee_plan_read on public.fee_plans;
drop policy if exists fee_plan_owner_write on public.fee_plans;

-- Same rules as shifts: everyone in the branch reads, only the owner writes (plan lock).
create policy fee_plan_read on public.fee_plans for select to authenticated
  using (public.can_access_branch(branch_id));
create policy fee_plan_owner_write on public.fee_plans for all to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));

grant select, insert, update, delete on public.fee_plans to authenticated;
