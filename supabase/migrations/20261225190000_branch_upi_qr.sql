-- Step 13E-2b: library's own UPI QR. Text read from the QR the owner uploaded
-- (upi://pay?pa=...). Owners already update their branches (branch_owner_update),
-- so no new policy. Safe to run more than once.
alter table public.branches add column if not exists upi_qr text;
alter table public.branches drop constraint if exists branches_upi_qr_check;
alter table public.branches add constraint branches_upi_qr_check
  check (upi_qr is null or (length(upi_qr) <= 1000 and upi_qr ~* '^upi://pay\?'));
