-- =====================================================================
-- LibraryPro — database foundation (Supabase / Postgres 15+)
-- Source of truth: handoff/spec/prompt-1-original.txt + handoff/04-decisions.md
-- NOT applied anywhere yet. Apply only on the owner's own Supabase project
-- (never Lovable Cloud). Times/dates use Asia/Kolkata.
-- Assumptions are marked "ASSUMPTION" — confirm with the owner.
-- =====================================================================

-- ---------- Enums ----------
create type public.app_role            as enum ('super_admin','owner','staff');
create type public.student_status      as enum ('active','left');
create type public.booking_kind        as enum ('regular','general','trial');
-- ASSUMPTION: spec only says "status". A freeze does not change status;
-- a seat stays booked until "End booking" (ended) or "Mark as left" (left).
create type public.booking_status      as enum ('active','ended','left','cancelled');
create type public.payment_mode        as enum ('cash','upi');
create type public.plan_history_type   as enum ('free_trial','paid_trial','paid');
create type public.plan_history_mode   as enum ('upi','cash','free');
create type public.waitlist_status     as enum ('waiting','notified','joined','removed');
create type public.announcement_target as enum ('all','trial','expired','selected');

-- India-local "today"
create or replace function public.lp_today() returns date
language sql stable set search_path = public as $$
  select (now() at time zone 'Asia/Kolkata')::date
$$;

-- ---------- Tables ----------
create table public.plans (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  price       numeric(10,2) not null check (price >= 0),
  max_seats   int  not null check (max_seats >= 0),
  max_branches int not null check (max_branches >= 0),
  max_shifts  int  not null check (max_shifts between 0 and 4),
  -- keys: staff, expenses, id_cards, waitlist, backup_restore
  features    jsonb not null default '{}'::jsonb,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.organizations (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  owner_name   text not null,
  phone        text not null,
  city         text,
  plan_id      uuid references public.plans(id),
  plan_expiry  date,
  max_branches int check (max_branches >= 0),   -- optional per-org override of plan limit
  suspended    boolean not null default false,
  created_at   timestamptz not null default now()
);

create table public.profiles (
  user_id              uuid primary key references auth.users(id) on delete cascade,
  role                 public.app_role not null,
  org_id               uuid references public.organizations(id) on delete cascade,
  must_change_password boolean not null default true,
  language             text not null default 'en' check (language in ('en','hi','hinglish')),
  last_seen_at         timestamptz,
  constraint profiles_org_required check (role = 'super_admin' or org_id is not null)
);

create table public.branches (
  id            uuid primary key default gen_random_uuid(),
  branch_no     bigint generated always as identity unique,  -- used for invoice prefix LIB<branch_no>
  org_id        uuid not null references public.organizations(id) on delete cascade,
  name          text not null,
  address       text,
  total_seats   int not null default 0 check (total_seats >= 0),
  general_seats int not null default 0 check (general_seats >= 0),
  default_fee   numeric(10,2),
  upi_id        text,
  wifi_text     text,
  rules_text    text,
  reminder_days int not null default 5 check (reminder_days >= 0),
  seat_colors   jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);
create index on public.branches(org_id);

create table public.shifts (
  id         uuid primary key default gen_random_uuid(),
  branch_id  uuid not null references public.branches(id) on delete cascade,
  name       text not null,
  start_time time not null,
  end_time   time not null,
  bit        smallint not null check (bit in (1,2,4,8)),
  unique (branch_id, bit)
);

create table public.seats (
  id        uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  seat_no   text not null,
  unique (branch_id, seat_no)
);

create table public.students (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branches(id) on delete cascade,
  name        text not null,
  phone       text,
  address     text,
  target_exam text,
  photo_path  text,   -- R2 key <org_id>/<branch_id>/<student_id>.webp (private bucket)
  thumb_path  text,
  joined_on   date not null default public.lp_today(),
  status      public.student_status not null default 'active',
  deleted_at  timestamptz,          -- recycle bin; purge after 30 days (incl. R2 photos)
  created_at  timestamptz not null default now()
);
create index on public.students(branch_id, status) where deleted_at is null;
create index on public.students(branch_id, name);

create table public.bookings (
  id               uuid primary key default gen_random_uuid(),
  branch_id        uuid not null references public.branches(id) on delete cascade,
  student_id       uuid not null references public.students(id) on delete cascade,
  seat_id          uuid references public.seats(id) on delete restrict,
  kind             public.booking_kind not null,
  slot_mask        int  not null check (slot_mask between 1 and 15),  -- OR of shift bits; full day = OR of all
  start_date       date not null,
  end_date         date not null,
  fee              numeric(10,2) not null default 0 check (fee >= 0),
  locker_fee       numeric(10,2) not null default 0 check (locker_fee >= 0),
  discount         numeric(10,2) not null default 0 check (discount >= 0),
  token_amount     numeric(10,2) not null default 0 check (token_amount >= 0),
  status           public.booking_status not null default 'active',
  last_reminded_on date,
  created_at       timestamptz not null default now(),
  check (end_date >= start_date),
  check (kind <> 'regular' or seat_id is not null),
  check (kind <> 'general' or seat_id is null)
);
create index on public.bookings(seat_id, status);
create index on public.bookings(branch_id, status, end_date);
create index on public.bookings(student_id);

create table public.booking_freezes (
  id         uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  from_date  date not null,
  to_date    date not null,
  days       int  not null check (days > 0),
  reason     text,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);

create table public.payments (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branches(id) on delete cascade,
  student_id  uuid not null references public.students(id) on delete cascade,
  booking_id  uuid references public.bookings(id) on delete set null,
  amount      numeric(10,2) not null check (amount > 0),
  mode        public.payment_mode not null,
  paid_on     date not null default public.lp_today(),
  period_from date,
  period_to   date,
  invoice_no  text unique,   -- set by trigger: LIB<branch_no>-0001, branch-wise, never duplicated
  created_at  timestamptz not null default now()
);
create index on public.payments(branch_id, paid_on);
create index on public.payments(booking_id);

create table public.invoice_counters (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  last_no   int not null default 0
);

create table public.expenses (
  id        uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  category  text not null,
  amount    numeric(10,2) not null check (amount > 0),
  mode      public.payment_mode not null,
  spent_on  date not null default public.lp_today(),
  note      text
);
create index on public.expenses(branch_id, spent_on);

create table public.waitlist (
  id         uuid primary key default gen_random_uuid(),
  branch_id  uuid not null references public.branches(id) on delete cascade,
  name       text not null,
  phone      text,
  shift_mask int check (shift_mask between 1 and 15),
  note       text,
  status     public.waitlist_status not null default 'waiting',
  created_at timestamptz not null default now()
);

create table public.staff_permissions (
  user_id            uuid primary key references auth.users(id) on delete cascade,
  org_id             uuid not null references public.organizations(id) on delete cascade,
  branch_ids         uuid[] not null default '{}',
  can_view_seats     boolean not null default false,
  can_add_students   boolean not null default false,
  can_collect_fees   boolean not null default false,
  can_view_analytics boolean not null default false,
  can_view_expenses  boolean not null default false
);

create table public.plan_history (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  type       public.plan_history_type not null,
  days       int not null check (days > 0),
  amount     numeric(10,2) not null default 0,
  mode       public.plan_history_mode not null,
  note       text,
  start_date date not null,
  end_date   date not null,
  created_at timestamptz not null default now()
);

create table public.announcements (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  message    text not null,
  target     public.announcement_target not null default 'all',
  org_ids    uuid[] not null default '{}',
  pinned     boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, org_id)
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  org_id     uuid references public.organizations(id) on delete cascade,
  user_id    uuid,
  action     text not null,
  entity     text not null,
  entity_id  uuid,
  created_at timestamptz not null default now()
);
create index on public.audit_log(created_at);

create table public.platform_settings (
  key       text primary key,
  value     text,
  is_public boolean not null default false   -- public keys readable by every signed-in user (lock screen contact)
);

-- ---------- Helper functions (SECURITY DEFINER, used by RLS) ----------
create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where user_id = auth.uid()
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'super_admin' from public.profiles where user_id = auth.uid()), false)
$$;

create or replace function public.my_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.profiles where user_id = auth.uid()
$$;

create or replace function public.branch_org(b uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.branches where id = b
$$;

-- owner: any branch of own org; staff: only assigned branches; super_admin: all
create or replace function public.can_access_branch(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when public.is_super_admin() then true
    when public.my_role() = 'owner' then public.branch_org(b) = public.my_org_id()
    when public.my_role() = 'staff' then exists (
      select 1 from public.staff_permissions sp
      where sp.user_id = auth.uid() and sp.org_id = public.branch_org(b) and b = any(sp.branch_ids))
    else false end
$$;

-- permission flag check: true for owner/super_admin, staff need the flag
create or replace function public.has_flag(flag text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r public.app_role := public.my_role(); ok boolean;
begin
  if r in ('super_admin','owner') then return true; end if;
  if r is distinct from 'staff' then return false; end if;
  select case flag
    when 'can_view_seats'     then can_view_seats
    when 'can_add_students'   then can_add_students
    when 'can_collect_fees'   then can_collect_fees
    when 'can_view_analytics' then can_view_analytics
    when 'can_view_expenses'  then can_view_expenses
    else false end
  into ok from public.staff_permissions where user_id = auth.uid();
  return coalesce(ok, false);
end $$;

-- Plan lock: writes allowed only if org not suspended and plan_expiry >= today (IST)
create or replace function public.org_writable(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not suspended and plan_expiry is not null and plan_expiry >= public.lp_today()
                   from public.organizations where id = o), false)
$$;

create or replace function public.branch_writable(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.org_writable(public.branch_org(b))
$$;

-- ---------- Plan limit triggers ----------
create or replace function public.trg_limit_branches() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select coalesce(o.max_branches, p.max_branches) into lim
    from public.organizations o left join public.plans p on p.id = o.plan_id where o.id = new.org_id;
  if lim is null then raise exception 'LP_NO_PLAN: organization has no plan assigned'; end if;
  perform pg_advisory_xact_lock(hashtext('branches:' || new.org_id));
  select count(*) into cnt from public.branches where org_id = new.org_id;
  if cnt >= lim then
    raise exception 'LP_LIMIT_BRANCHES: plan allows % branch(es)', lim;
  end if;
  return new;
end $$;
create trigger limit_branches before insert on public.branches
  for each row execute function public.trg_limit_branches();

-- ASSUMPTION: plans.max_seats is the total across all branches of the organization.
create or replace function public.trg_limit_seats() returns trigger
language plpgsql security definer set search_path = public as $$
declare o uuid := public.branch_org(new.branch_id); lim int; cnt int;
begin
  select p.max_seats into lim from public.organizations g join public.plans p on p.id = g.plan_id where g.id = o;
  if lim is null then raise exception 'LP_NO_PLAN: organization has no plan assigned'; end if;
  perform pg_advisory_xact_lock(hashtext('seats:' || o));
  select count(*) into cnt from public.seats s join public.branches b on b.id = s.branch_id where b.org_id = o;
  if cnt >= lim then
    raise exception 'LP_LIMIT_SEATS: plan allows % seat(s)', lim;
  end if;
  return new;
end $$;
create trigger limit_seats before insert on public.seats
  for each row execute function public.trg_limit_seats();

-- ASSUMPTION: plans.max_shifts is per branch (max 4 because bits are 1,2,4,8).
create or replace function public.trg_limit_shifts() returns trigger
language plpgsql security definer set search_path = public as $$
declare lim int; cnt int;
begin
  select p.max_shifts into lim from public.organizations g join public.plans p on p.id = g.plan_id
   where g.id = public.branch_org(new.branch_id);
  if lim is null then raise exception 'LP_NO_PLAN: organization has no plan assigned'; end if;
  perform pg_advisory_xact_lock(hashtext('shifts:' || new.branch_id));
  select count(*) into cnt from public.shifts where branch_id = new.branch_id;
  if cnt >= lim then
    raise exception 'LP_LIMIT_SHIFTS: plan allows % shift(s) per branch', lim;
  end if;
  return new;
end $$;
create trigger limit_shifts before insert on public.shifts
  for each row execute function public.trg_limit_shifts();

-- ---------- Booking rules ----------
-- Seat booking: reject if another ACTIVE booking on same seat has overlapping dates
-- and (slot_mask & other.slot_mask) <> 0. Morning(1)+Evening(4) on one seat is allowed.
-- No-seat (general, or trial without seat): per shift bit, overlapping active no-seat
-- bookings must stay below branches.general_seats (conservative: counts any date overlap).
create or replace function public.trg_booking_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare cap int; b int; cnt int;
begin
  if new.status <> 'active' then return new; end if;

  if not exists (select 1 from public.students where id = new.student_id and branch_id = new.branch_id) then
    raise exception 'LP_BOOKING_BRANCH: student does not belong to this branch';
  end if;

  if new.seat_id is not null then
    if not exists (select 1 from public.seats where id = new.seat_id and branch_id = new.branch_id) then
      raise exception 'LP_BOOKING_BRANCH: seat does not belong to this branch';
    end if;
    perform pg_advisory_xact_lock(hashtext('seat:' || new.seat_id));
    if exists (
      select 1 from public.bookings x
       where x.seat_id = new.seat_id and x.status = 'active' and x.id <> new.id
         and daterange(x.start_date, x.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
         and (x.slot_mask & new.slot_mask) <> 0)
    then
      raise exception 'LP_SEAT_OVERLAP: seat already booked for an overlapping shift and date';
    end if;
  else
    select general_seats into cap from public.branches where id = new.branch_id;
    perform pg_advisory_xact_lock(hashtext('general:' || new.branch_id));
    foreach b in array array[1,2,4,8] loop
      if (new.slot_mask & b) <> 0 then
        select count(*) into cnt from public.bookings x
         where x.branch_id = new.branch_id and x.seat_id is null and x.status = 'active' and x.id <> new.id
           and daterange(x.start_date, x.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')
           and (x.slot_mask & b) <> 0;
        if cnt >= coalesce(cap, 0) then
          raise exception 'LP_GENERAL_FULL: no general seats left for shift bit %', b;
        end if;
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger booking_rules before insert or update of seat_id, slot_mask, start_date, end_date, status, branch_id, student_id
  on public.bookings for each row execute function public.trg_booking_rules();

-- Freeze adds its days to the booking's end_date (removing a freeze takes them back).
create or replace function public.trg_freeze_apply() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    update public.bookings set end_date = end_date + new.days where id = new.booking_id;
    return new;
  elsif tg_op = 'DELETE' then
    update public.bookings set end_date = end_date - old.days where id = old.booking_id;
    return old;
  end if;
  return null;
end $$;
create or replace function public.trg_freeze_days() returns trigger
language plpgsql set search_path = public as $$
begin
  new.days := (new.to_date - new.from_date) + 1;
  return new;
end $$;
create trigger freeze_days before insert on public.booking_freezes
  for each row execute function public.trg_freeze_days();
create trigger freeze_apply after insert or delete on public.booking_freezes
  for each row execute function public.trg_freeze_apply();
-- freezes are immutable: delete and re-create to change
create or replace function public.trg_no_update() returns trigger language plpgsql as $$
begin raise exception 'LP_IMMUTABLE: delete and re-create instead of updating'; end $$;
create trigger freeze_no_update before update on public.booking_freezes
  for each row execute function public.trg_no_update();

-- Atomic branch-wise invoice numbers: LIB<branch_no>-0001
create or replace function public.trg_invoice_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; bno bigint;
begin
  insert into public.invoice_counters(branch_id, last_no) values (new.branch_id, 1)
  on conflict (branch_id) do update set last_no = public.invoice_counters.last_no + 1
  returning last_no into n;
  select branch_no into bno from public.branches where id = new.branch_id;
  new.invoice_no := 'LIB' || bno || '-' || lpad(n::text, 4, '0');
  return new;
end $$;
create trigger payment_invoice_no before insert on public.payments
  for each row execute function public.trg_invoice_no();
create or replace function public.trg_invoice_locked() returns trigger language plpgsql as $$
begin
  if new.invoice_no is distinct from old.invoice_no then
    raise exception 'LP_INVOICE_LOCKED: invoice number cannot change';
  end if;
  return new;
end $$;
create trigger payment_invoice_locked before update on public.payments
  for each row execute function public.trg_invoice_locked();

-- Users may update only language/last_seen_at/must_change_password(true->false) on their own profile
create or replace function public.trg_profile_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_super_admin() or auth.uid() is null then return new; end if;  -- service role / super admin
  if new.role is distinct from old.role or new.org_id is distinct from old.org_id
     or (new.must_change_password and not old.must_change_password) then
    raise exception 'LP_PROFILE_LOCKED: only language and password flag can be changed';
  end if;
  return new;
end $$;
create trigger profile_guard before update on public.profiles
  for each row execute function public.trg_profile_guard();

-- ---------- Computed views (never stored) ----------
create view public.booking_balances with (security_invoker = true) as
select b.id as booking_id, b.branch_id, b.student_id, b.seat_id, b.kind, b.slot_mask,
       b.start_date, b.end_date, b.status,
       (b.end_date - public.lp_today()) as days_left,
       (b.fee + b.locker_fee - b.discount) as total_due,
       coalesce(p.paid, 0) as paid,
       (b.fee + b.locker_fee - b.discount) - coalesce(p.paid, 0) as balance_due
  from public.bookings b
  left join (select booking_id, sum(amount) as paid from public.payments group by booking_id) p
         on p.booking_id = b.id;

create view public.org_status with (security_invoker = true) as
select o.id as org_id, o.name, o.plan_id, o.plan_expiry, o.suspended,
       (o.plan_expiry - public.lp_today()) as plan_days_left,
       not public.org_writable(o.id) as is_locked
  from public.organizations o;

-- ---------- Row Level Security ----------
alter table public.plans              enable row level security;
alter table public.organizations      enable row level security;
alter table public.profiles           enable row level security;
alter table public.branches           enable row level security;
alter table public.shifts             enable row level security;
alter table public.seats              enable row level security;
alter table public.students           enable row level security;
alter table public.bookings           enable row level security;
alter table public.booking_freezes    enable row level security;
alter table public.payments           enable row level security;
alter table public.invoice_counters   enable row level security;
alter table public.expenses           enable row level security;
alter table public.waitlist           enable row level security;
alter table public.staff_permissions  enable row level security;
alter table public.plan_history       enable row level security;
alter table public.announcements      enable row level security;
alter table public.announcement_reads enable row level security;
alter table public.audit_log          enable row level security;
alter table public.platform_settings  enable row level security;

-- super_admin: full access everywhere
do $$ declare t text; begin
  foreach t in array array['plans','organizations','profiles','branches','shifts','seats','students',
    'bookings','booking_freezes','payments','invoice_counters','expenses','waitlist','staff_permissions',
    'plan_history','announcements','announcement_reads','audit_log','platform_settings'] loop
    execute format('create policy super_admin_all on public.%I for all to authenticated
                    using (public.is_super_admin()) with check (public.is_super_admin())', t);
  end loop;
end $$;

-- plans: every signed-in user can read active plans
create policy plans_read on public.plans for select to authenticated using (active);

-- organizations / profiles
create policy org_read_own on public.organizations for select to authenticated using (id = public.my_org_id());
create policy profile_read_own on public.profiles for select to authenticated
  using (user_id = auth.uid() or (public.my_role() = 'owner' and org_id = public.my_org_id()));
create policy profile_update_own on public.profiles for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- branches / shifts: read for org members with access; owner manages
create policy branch_read on public.branches for select to authenticated using (public.can_access_branch(id));
create policy branch_owner_write on public.branches for insert to authenticated
  with check (public.my_role() = 'owner' and org_id = public.my_org_id() and public.org_writable(org_id));
create policy branch_owner_update on public.branches for update to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id())
  with check (public.my_role() = 'owner' and org_id = public.my_org_id() and public.org_writable(org_id));

create policy shift_read on public.shifts for select to authenticated using (public.can_access_branch(branch_id));
create policy shift_owner_write on public.shifts for all to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));

-- seats: staff read needs can_view_seats; owner writes (plan lock)
create policy seat_read on public.seats for select to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_view_seats'));
create policy seat_owner_write on public.seats for all to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));

-- students: read all assigned; write needs can_add_students (plan lock)
create policy student_read on public.students for select to authenticated using (public.can_access_branch(branch_id));
create policy student_write on public.students for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_writable(branch_id))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_writable(branch_id));

-- bookings: read needs can_view_seats; write needs can_add_students (ASSUMPTION) (plan lock)
create policy booking_read on public.bookings for select to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_view_seats'));
create policy booking_write on public.bookings for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_writable(branch_id))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_writable(branch_id));

create policy freeze_read on public.booking_freezes for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and public.can_access_branch(b.branch_id)));
create policy freeze_write on public.booking_freezes for all to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and public.can_access_branch(b.branch_id)
                 and public.has_flag('can_add_students') and public.branch_writable(b.branch_id)))
  with check (exists (select 1 from public.bookings b where b.id = booking_id and public.can_access_branch(b.branch_id)
                 and public.has_flag('can_add_students') and public.branch_writable(b.branch_id)));

-- payments: staff read/insert need can_collect_fees; only owner updates/deletes (plan lock)
create policy payment_read on public.payments for select to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_collect_fees'));
create policy payment_insert on public.payments for insert to authenticated
  with check (public.can_access_branch(branch_id) and public.has_flag('can_collect_fees') and public.branch_writable(branch_id));
create policy payment_owner_change on public.payments for update to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));
create policy payment_owner_delete on public.payments for delete to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));

-- expenses: can_view_expenses for read and write (plan lock on writes)
create policy expense_read on public.expenses for select to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_view_expenses'));
create policy expense_write on public.expenses for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_view_expenses') and public.branch_writable(branch_id))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_view_expenses') and public.branch_writable(branch_id));

-- waitlist: read all assigned; write can_add_students (plan lock)
create policy waitlist_read on public.waitlist for select to authenticated using (public.can_access_branch(branch_id));
create policy waitlist_write on public.waitlist for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_writable(branch_id))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_writable(branch_id));

-- staff_permissions: owner manages own org; staff reads own row
create policy staffperm_owner on public.staff_permissions for all to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id())
  with check (public.my_role() = 'owner' and org_id = public.my_org_id());
create policy staffperm_self on public.staff_permissions for select to authenticated using (user_id = auth.uid());

-- plan_history: owner reads own
create policy planhist_read on public.plan_history for select to authenticated using (org_id = public.my_org_id());

-- announcements: targeted reads
create policy announcement_read on public.announcements for select to authenticated using (
  (expires_at is null or expires_at > now()) and public.my_org_id() is not null and (
    target = 'all'
    or (target = 'selected' and public.my_org_id() = any(org_ids))
    or (target = 'expired' and exists (select 1 from public.organizations o
          where o.id = public.my_org_id() and (o.plan_expiry is null or o.plan_expiry < public.lp_today())))
    or (target = 'trial' and (select ph.type from public.plan_history ph where ph.org_id = public.my_org_id()
          order by ph.start_date desc, ph.created_at desc limit 1) in ('free_trial','paid_trial'))
  ));
create policy announcement_reads_own on public.announcement_reads for all to authenticated
  using (org_id = public.my_org_id()) with check (org_id = public.my_org_id());

-- audit_log: owner reads own org; members insert own actions
create policy audit_read on public.audit_log for select to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id());
create policy audit_insert on public.audit_log for insert to authenticated
  with check (org_id = public.my_org_id() and user_id = auth.uid());

-- platform_settings: public keys readable (lock screen contact number etc.)
create policy settings_public_read on public.platform_settings for select to authenticated using (is_public);

-- invoice_counters: only via trigger (security definer); no direct policies besides super admin.

-- ---------- Grants ----------
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ---------- Maintenance helpers (scheduled in a separate migration) ----------
create or replace function public.purge_old_audit_logs() returns void
language sql security definer set search_path = public as $$
  delete from public.audit_log where created_at < now() - interval '90 days'
$$;
-- Students in recycle bin > 30 days. Permanent delete must ALSO remove R2 photos,
-- so this only LISTS them; the R2 edge/server function deletes photo + row together.
create or replace view public.students_due_for_purge with (security_invoker = true) as
select id, branch_id, photo_path, thumb_path, deleted_at
  from public.students where deleted_at is not null and deleted_at < now() - interval '30 days';

-- ---------- Seed: sample editable plans & settings (prices are DATA, edit anytime) ----------
insert into public.plans (name, price, max_seats, max_branches, max_shifts, features) values
  ('Basic',    299, 50,  1, 2, '{"staff":false,"expenses":false,"id_cards":false,"waitlist":false,"backup_restore":false}'),
  ('Standard', 499, 120, 2, 4, '{"staff":true,"expenses":true,"id_cards":false,"waitlist":true,"backup_restore":false}'),
  ('Pro',      799, 300, 5, 4, '{"staff":true,"expenses":true,"id_cards":true,"waitlist":true,"backup_restore":true}');

insert into public.platform_settings (key, value, is_public) values
  ('default_monthly_price', null, false),
  ('admin_contact_number',  null, true),
  ('public_app_url',        null, true),
  ('wa_credentials_en',     null, false),
  ('wa_credentials_hi',     null, false),
  ('wa_credentials_hinglish', null, false);
