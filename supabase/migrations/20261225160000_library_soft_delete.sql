-- Step 13C-3: Delete library with a 30-day restore window.
-- Super Admin → library details → Delete library sets deleted_at (recycle bin).
-- Restore clears it. "Delete forever" (or 30 days later) is done by the server
-- function src/lib/delete-library.functions.ts, which also removes the owner/staff
-- logins and the library's R2 photos, so the database never deletes it by itself.
-- Safe to run more than once.
alter table public.organizations
  add column if not exists deleted_at timestamptz;

create index if not exists organizations_deleted_at_idx
  on public.organizations (deleted_at) where deleted_at is not null;

-- A deleted library is locked exactly like a suspended one: owner and staff
-- can no longer write anything (every write policy already uses org_writable).
create or replace function public.org_writable(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not suspended and deleted_at is null
                          and plan_expiry is not null and plan_expiry >= public.lp_today()
                   from public.organizations where id = o), false)
$$;
