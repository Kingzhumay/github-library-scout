-- Step 13E-2b checks. Run on a throwaway database AFTER all migrations:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/branch_upi_qr.test.sql
-- Ends with "BRANCH UPI QR TESTS PASSED". Everything is rolled back.
begin;
do $$
declare o uuid; b uuid;
begin
  insert into public.organizations (name, owner_name, phone, plan_id, plan_expiry)
    values ('QR test', 'Q', '9000000001', (select id from plans where name = 'Pro'), lp_today() + 30)
    returning id into o;
  insert into public.branches (org_id, name) values (o, 'B') returning id into b;
  update public.branches set upi_qr = 'upi://pay?pa=a.b@okaxis&pn=X' where id = b;
  update public.branches set upi_qr = 'UPI://pay?pa=a.b@okaxis' where id = b;
  update public.branches set upi_qr = null where id = b;
  begin
    update public.branches set upi_qr = 'https://evil.example' where id = b;
    raise exception 'FAILED: non-UPI text accepted';
  exception when check_violation then null;
  end;
  begin
    update public.branches set upi_qr = 'upi://pay?pa=a@b&x=' || repeat('y', 1000) where id = b;
    raise exception 'FAILED: too long accepted';
  exception when check_violation then null;
  end;
  raise notice 'BRANCH UPI QR TESTS PASSED';
end $$;
rollback;
