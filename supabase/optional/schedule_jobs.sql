-- LibraryPro scheduled jobs (run once on the owner's Supabase AFTER the foundation migration).
-- Needs the pg_cron extension (Supabase: Database -> Extensions -> pg_cron).
-- 20:30 UTC = 02:00 Asia/Kolkata.
create extension if not exists pg_cron;
select cron.schedule('librarypro-audit-cleanup', '30 20 * * *', $$select public.purge_old_audit_logs()$$);
-- Recycle-bin purge (30 days) is NOT a pure SQL job: photos live in private R2, so the
-- server function must delete R2 objects and the student row together using
-- public.students_due_for_purge. Schedule that function once it exists.
