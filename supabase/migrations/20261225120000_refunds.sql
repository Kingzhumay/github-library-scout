-- Refund & correction log.
-- Refunds and wrong-entry removals already reduce/delete rows in public.payments,
-- so "Collected" only shows money the library kept. This table keeps a record
-- of that money so Analytics can show a Refunds section.
--   kind = 'refund'      → money given back to the student
--   kind = 'correction'  → a payment saved by mistake (wrong / test / double entry)
-- Safe to run more than once.

create table if not exists public.refunds (
  id          uuid primary key default gen_random_uuid(),
  branch_id   uuid not null references public.branches(id) on delete cascade,
  student_id  uuid references public.students(id) on delete set null,
  booking_id  uuid references public.bookings(id) on delete set null,
  amount      numeric(10,2) not null check (amount > 0),
  mode        public.payment_mode not null default 'cash',
  kind        text not null default 'refund' check (kind in ('refund', 'correction')),
  invoice_no  text,
  note        text,
  refunded_on date not null default public.lp_today(),
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists refunds_branch_day_idx on public.refunds(branch_id, refunded_on);

alter table public.refunds enable row level security;

drop policy if exists refund_read on public.refunds;
drop policy if exists refund_owner_insert on public.refunds;
drop policy if exists refund_owner_delete on public.refunds;

-- Same rules as payments: readers need can_collect_fees, only the owner writes (plan lock).
create policy refund_read on public.refunds for select to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_collect_fees'));
create policy refund_owner_insert on public.refunds for insert to authenticated
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));
create policy refund_owner_delete on public.refunds for delete to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_writable(branch_id));

grant select, insert, delete on public.refunds to authenticated;
