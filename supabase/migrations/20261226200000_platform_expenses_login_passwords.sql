-- 26 Dec: Super Admin expenses + last password set for each login (Super Admin only).
-- Run once in Supabase SQL Editor, then: NOTIFY pgrst, 'reload schema';

-- 1. Platform (Super Admin) expenses: server, domain, marketing ...
create table if not exists public.platform_expenses (
  id         uuid primary key default gen_random_uuid(),
  category   text not null,
  amount     numeric(10,2) not null check (amount > 0),
  mode       public.payment_mode not null,
  spent_on   date not null default public.lp_today(),
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists platform_expenses_spent_on_idx on public.platform_expenses(spent_on);
alter table public.platform_expenses enable row level security;
drop policy if exists super_admin_all on public.platform_expenses;
create policy super_admin_all on public.platform_expenses for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
grant select, insert, update, delete on public.platform_expenses to authenticated;

-- 2. Last password given to a login by the Super Admin or the owner.
-- Only the Super Admin can read it. The row is removed when the person sets
-- their own password, so a password they chose themselves is never stored.
create table if not exists public.login_passwords (
  user_id  uuid primary key references auth.users(id) on delete cascade,
  password text not null,
  set_by   uuid references auth.users(id) on delete set null,
  set_at   timestamptz not null default now()
);
alter table public.login_passwords enable row level security;
drop policy if exists super_admin_all on public.login_passwords;
create policy super_admin_all on public.login_passwords for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists login_password_forget_own on public.login_passwords;
create policy login_password_forget_own on public.login_passwords for delete to authenticated
  using (user_id = auth.uid());
grant select, insert, update, delete on public.login_passwords to authenticated;

-- 3. Platform default colour theme (Super Admin can change it in Settings).
insert into public.platform_settings (key, value, is_public)
values ('default_accent', 'orange', true)
on conflict (key) do nothing;
