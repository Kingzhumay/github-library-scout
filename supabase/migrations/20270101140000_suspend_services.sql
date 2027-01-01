-- Step 8.8a (1 Jan 2027, owner request): Super Admin chooses which services stay ON while a
-- library is suspended. Before this, suspend = every owner / staff write blocked.
-- Now organizations.suspend_keep_on lists the services that keep working during suspend
-- (default empty = same as before: everything off). Plan expiry and library delete still
-- lock everything, whatever is in the list. Only Super Admin can change the list
-- (organizations has no owner / staff write policy). Safe to run more than once.
--
-- Services:
--   students      = students, bookings (seat allot), booking freezes, waitlist
--   fees          = payments (collect / edit / delete), refunds
--   setup         = library settings (branches), shifts, seats, fee plans
--   expenses      = expenses
--   announcements = owner notices to students (create / edit)
--   student_app   = student app actions (booking, check-in / out, leave, "I was present");
--                   checked on the Worker (libraryState), not in RLS

alter table public.organizations
  add column if not exists suspend_keep_on text[] not null default '{}';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'organizations_suspend_keep_on_check'
                 and conrelid = 'public.organizations'::regclass) then
    alter table public.organizations add constraint organizations_suspend_keep_on_check
      check (suspend_keep_on <@ array['students','fees','setup','expenses','announcements','student_app']::text[]);
  end if;
end $$;

-- Same rule as org_writable(), except that a suspended library still allows the
-- services Super Admin kept on. org_writable() itself is not changed.
create or replace function public.org_service_on(o uuid, svc text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select deleted_at is null
                          and plan_expiry is not null and plan_expiry >= public.lp_today()
                          and (not suspended or svc = any(suspend_keep_on))
                   from public.organizations where id = o), false)
$$;

create or replace function public.branch_service_on(b uuid, svc text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_super_admin() or public.org_service_on(public.branch_org(b), svc)
$$;

revoke all on function public.org_service_on(uuid, text) from public, anon;
revoke all on function public.branch_service_on(uuid, text) from public, anon;
grant execute on function public.org_service_on(uuid, text) to authenticated, service_role;
grant execute on function public.branch_service_on(uuid, text) to authenticated, service_role;

-- ---------- students ----------
drop policy if exists student_write on public.students;
create policy student_write on public.students for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_service_on(branch_id, 'students'))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_service_on(branch_id, 'students'));

drop policy if exists booking_write on public.bookings;
create policy booking_write on public.bookings for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_service_on(branch_id, 'students'))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_service_on(branch_id, 'students'));

drop policy if exists freeze_write on public.booking_freezes;
create policy freeze_write on public.booking_freezes for all to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_id and public.can_access_branch(b.branch_id)
                 and public.has_flag('can_add_students') and public.branch_service_on(b.branch_id, 'students')))
  with check (exists (select 1 from public.bookings b where b.id = booking_id and public.can_access_branch(b.branch_id)
                 and public.has_flag('can_add_students') and public.branch_service_on(b.branch_id, 'students')));

drop policy if exists waitlist_write on public.waitlist;
create policy waitlist_write on public.waitlist for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_service_on(branch_id, 'students'))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_add_students') and public.branch_service_on(branch_id, 'students'));

-- ---------- fees ----------
drop policy if exists payment_insert on public.payments;
create policy payment_insert on public.payments for insert to authenticated
  with check (public.can_access_branch(branch_id) and public.has_flag('can_collect_fees') and public.branch_service_on(branch_id, 'fees'));
drop policy if exists payment_owner_change on public.payments;
create policy payment_owner_change on public.payments for update to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'fees'))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'fees'));
drop policy if exists payment_owner_delete on public.payments;
create policy payment_owner_delete on public.payments for delete to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'fees'));

drop policy if exists refund_owner_insert on public.refunds;
create policy refund_owner_insert on public.refunds for insert to authenticated
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'fees'));
drop policy if exists refund_owner_delete on public.refunds;
create policy refund_owner_delete on public.refunds for delete to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'fees'));

-- ---------- setup ----------
drop policy if exists branch_owner_write on public.branches;
create policy branch_owner_write on public.branches for insert to authenticated
  with check (public.my_role() = 'owner' and org_id = public.my_org_id() and public.org_service_on(org_id, 'setup'));
drop policy if exists branch_owner_update on public.branches;
create policy branch_owner_update on public.branches for update to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id())
  with check (public.my_role() = 'owner' and org_id = public.my_org_id() and public.org_service_on(org_id, 'setup'));

drop policy if exists shift_owner_write on public.shifts;
create policy shift_owner_write on public.shifts for all to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'setup'));

drop policy if exists seat_owner_write on public.seats;
create policy seat_owner_write on public.seats for all to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'setup'))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'setup'));

drop policy if exists fee_plan_owner_write on public.fee_plans;
create policy fee_plan_owner_write on public.fee_plans for all to authenticated
  using (public.my_role() = 'owner' and public.can_access_branch(branch_id))
  with check (public.my_role() = 'owner' and public.can_access_branch(branch_id) and public.branch_service_on(branch_id, 'setup'));

-- ---------- expenses ----------
drop policy if exists expense_write on public.expenses;
create policy expense_write on public.expenses for all to authenticated
  using (public.can_access_branch(branch_id) and public.has_flag('can_view_expenses') and public.branch_service_on(branch_id, 'expenses'))
  with check (public.can_access_branch(branch_id) and public.has_flag('can_view_expenses') and public.branch_service_on(branch_id, 'expenses'));

-- ---------- announcements ----------
drop policy if exists library_announcement_owner_insert on public.library_announcements;
create policy library_announcement_owner_insert on public.library_announcements for insert to authenticated
  with check (
    public.my_role() = 'owner' and org_id = public.my_org_id()
    and public.org_service_on(org_id, 'announcements')
    and source = 'owner' and created_by = auth.uid()
    and pushed_at is null and push_sent = 0
    and push_cursor is null and push_total = 0
  );
drop policy if exists library_announcement_owner_update on public.library_announcements;
create policy library_announcement_owner_update on public.library_announcements for update to authenticated
  using (public.my_role() = 'owner' and org_id = public.my_org_id())
  with check (public.my_role() = 'owner' and org_id = public.my_org_id() and public.org_service_on(org_id, 'announcements'));

-- ---------- shift setup RPC (same body as 20261228100000, lock check now per service) ----------
CREATE OR REPLACE FUNCTION public.lp_setup_full_half_shifts(p_branch uuid, p_first_name text, p_first_start time without time zone, p_first_end time without time zone, p_second_name text, p_second_start time without time zone, p_second_end time without time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare changed int;
begin
  if not (public.my_role() = 'owner' or public.is_super_admin())
     or not public.can_access_branch(p_branch) then
    raise exception 'LP_FORBIDDEN';
  end if;
  if not public.branch_service_on(p_branch, 'setup') then raise exception 'LP_LOCKED'; end if;
  if length(btrim(coalesce(p_first_name, ''))) < 2 or length(btrim(coalesce(p_second_name, ''))) < 2 then
    raise exception 'LP_BAD_NAME';
  end if;
  if p_first_start is null or p_first_end is null or p_second_start is null or p_second_end is null
     or p_first_start >= p_first_end or p_second_start >= p_second_end
     or p_first_end > p_second_start then
    raise exception 'LP_BAD_TIMES';
  end if;

  perform pg_advisory_xact_lock(hashtext('shifts:' || p_branch));
  if exists (select 1 from public.shifts where branch_id = p_branch) then
    raise exception 'LP_SHIFTS_EXIST';
  end if;

  perform set_config('lp.quick_shifts', 'on', true);
  insert into public.shifts (branch_id, name, start_time, end_time, bit) values
    (p_branch, btrim(p_first_name),  p_first_start,  p_first_end,  1),
    (p_branch, btrim(p_second_name), p_second_start, p_second_end, 2);
  perform set_config('lp.quick_shifts', '', true);

  update public.bookings set slot_mask = 3 where branch_id = p_branch and slot_mask = 1;
  get diagnostics changed = row_count;
  update public.waitlist  set shift_mask = 3 where branch_id = p_branch and shift_mask = 1;
  update public.fee_plans set slot_mask  = 3 where branch_id = p_branch and slot_mask  = 1;
  return changed;
end $function$

;
revoke all on function public.lp_setup_full_half_shifts(uuid, text, time, time, text, time, time) from public, anon;
grant execute on function public.lp_setup_full_half_shifts(uuid, text, time, time, text, time, time) to authenticated;
