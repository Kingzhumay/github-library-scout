-- =====================================================================
-- Step 8.5b (1 Jan 2027) — "PIN at every check-in" library setting
-- * branches.pin_every_checkin (default true): the student's login stays
--   saved, but each check-in / check-out asks for the 6-digit PIN again, so
--   someone holding an unlocked phone still can't check in for the student.
--   The owner turns it off per library in Library settings (existing
--   branch_owner_update policy: owner only; staff / students can't change it).
-- * The Worker (service key) reads it inside the same check-in request
--   (Step 10) and checks the PIN against student_logins.pin_check; wrong PINs
--   count toward the same lock as the login screen (8.3).
-- No new policy, grant or function. Idempotent: safe to run twice.
-- Run in the Supabase SQL Editor, then  NOTIFY pgrst, 'reload schema';
-- =====================================================================

alter table public.branches add column if not exists pin_every_checkin boolean not null default true;

comment on column public.branches.pin_every_checkin is
  'Step 8.5b: ask the student PIN at every check-in / check-out (default on).';
