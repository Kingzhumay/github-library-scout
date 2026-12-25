-- Library logo / photo, set by the Super Admin (Add library / library details).
-- Stored as a small compressed image data URL (max ~256px, a few KB), so no
-- storage bucket is needed. Owners and staff read it through org_read_own.
-- Safe to run more than once.
alter table public.organizations
  add column if not exists logo_url text;

alter table public.organizations
  drop constraint if exists organizations_logo_url_check;
alter table public.organizations
  add constraint organizations_logo_url_check
  check (logo_url is null or (logo_url like 'data:image/%' and length(logo_url) <= 200000));
