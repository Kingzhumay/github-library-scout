-- =====================================================================
-- Step 8.1b (31 Dec 2026) — student RLS (database only, no app change)
-- Audit of every policy for the coming 'student' login (8.2 / 9.3):
-- * Policies built on can_access_branch() / has_flag() already give a student
--   nothing (both return false for any role that is not super_admin / owner /
--   staff): students, bookings, payments, refunds, freezes, seats, shifts,
--   fee_plans, expenses, waitlist, branches. Policies built on my_role() =
--   'owner' / is_super_admin() also give nothing.
-- * Policies built ONLY on my_org_id() would have shown a student the owner's
--   data: organizations (owner phone, plan), plan_history (subscription money),
--   announcements (Super Admin → owner notices), announcement_reads,
--   audit_log insert, library_versions, lp_library_versions() (its check is
--   also made NULL-safe, section 5).
--   Fix (deny by default, also for future policies): my_org_id() now returns
--   NULL for a student, so all of them close at once. Owner / staff / Super
--   Admin get exactly the same value as before.
-- * Policies open to every signed-in user: plans (active), offers (active)
--   → now "and not a student". platform_settings is_public (support number,
--   app URL, accent colour) stays readable: it is public by design.
-- * New student policies (read only; every student write goes through the
--   Worker with the service key, Steps 8.2–11):
--     students   → own row only (not in recycle bin)
--     bookings   → own bookings only
--     payments   → own payments only
--     library_announcements → own library, not expired
-- * lp_seat_map(branch): free / occupied seats per shift for today, NO names,
--   no student / booking ids. Owner / staff (same branch rules as Seats),
--   Super Admin, a student of that library, and the Worker (service key, for
--   the public map in 9.1). Not callable by anon.
-- Idempotent: safe to run twice. Needs 8.1a (student_logins) first.
-- Run in the Supabase SQL Editor, then  NOTIFY pgrst, 'reload schema';
-- =====================================================================

-- 1. my_org_id(): NULL for students (role compared as text, like 8.1a).
create or replace function public.my_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select org_id from public.profiles where user_id = auth.uid() and role::text <> 'student'
$$;

-- The signed-in student's library (org of their own students row, and it must
-- match their profile). NULL for everyone else.
create or replace function public.my_student_org_id() returns uuid
language sql stable security definer set search_path = public as $$
  select b.org_id
    from public.students s
    join public.branches b on b.id = s.branch_id
    join public.profiles p on p.user_id = auth.uid() and p.org_id = b.org_id
   where s.id = public.my_student_id() and s.deleted_at is null
$$;
revoke all on function public.my_student_org_id() from public, anon;
grant execute on function public.my_student_org_id() to authenticated, service_role;

-- 2. Policies open to every signed-in user → not for students.
drop policy if exists plans_read on public.plans;
create policy plans_read on public.plans for select to authenticated
  using (active and not (select public.is_student()));

drop policy if exists offers_read_active on public.offers;
create policy offers_read_active on public.offers for select to authenticated
  using (active and public.lp_today() between start_date and end_date
         and (max_uses is null or used_count < max_uses)
         and not (select public.is_student()));

-- 3. Student reads only their own rows.
drop policy if exists student_self_read on public.students;
create policy student_self_read on public.students for select to authenticated
  using (id = (select public.my_student_id()) and deleted_at is null);

drop policy if exists booking_student_read on public.bookings;
create policy booking_student_read on public.bookings for select to authenticated
  using (student_id = (select public.my_student_id()));

drop policy if exists payment_student_read on public.payments;
create policy payment_student_read on public.payments for select to authenticated
  using (student_id = (select public.my_student_id()));

drop policy if exists library_announcement_student_read on public.library_announcements;
create policy library_announcement_student_read on public.library_announcements for select to authenticated
  using (org_id = (select public.my_student_org_id()) and (expires_at is null or expires_at > now()));

-- 4. Seat map without names: today's taken shift bits per seat.
create or replace function public.lp_seat_map(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  org uuid;
  today date := public.lp_today();
  out jsonb;
begin
  select b.org_id into org
    from public.branches b join public.organizations o on o.id = b.org_id
   where b.id = p_branch and o.deleted_at is null;
  if org is null then raise exception 'LP_NOT_FOUND' using errcode = '42501'; end if;
  -- uid null = Worker (service key): anon has no EXECUTE on this function.
  if uid is not null and not (
       public.is_super_admin()
       or (public.can_access_branch(p_branch) and public.has_flag('can_view_seats'))
       or coalesce(public.my_student_org_id() = org, false)) then
    raise exception 'LP_FORBIDDEN' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'branch_id', b.id,
    'branch_name', b.name,
    'library_name', o.name,
    'today', today,
    'shifts', coalesce((select jsonb_agg(jsonb_build_object(
        'bit', s.bit, 'name', s.name, 'start', to_char(s.start_time, 'HH24:MI'),
        'end', to_char(s.end_time, 'HH24:MI')) order by s.start_time, s.bit)
      from public.shifts s where s.branch_id = b.id), '[]'::jsonb),
    'seats', coalesce((select jsonb_agg(jsonb_build_object(
        'id', st.id, 'seat_no', st.seat_no,
        'taken', coalesce((select bit_or(k.slot_mask) from public.bookings k
                            where k.seat_id = st.id and k.status = 'active'
                              and k.start_date <= today and k.end_date >= today), 0))
        order by st.seat_no)
      from public.seats st where st.branch_id = b.id), '[]'::jsonb))
  into out
  from public.branches b join public.organizations o on o.id = b.org_id
  where b.id = p_branch;
  return out;
end $$;
revoke all on function public.lp_seat_map(uuid) from public, anon;
grant execute on function public.lp_seat_map(uuid) to authenticated, service_role;

-- 5. lp_library_versions(): with my_org_id() NULL the old check "o = my_org_id()"
--    became NULL and did NOT refuse a student who passed their own library id.
--    Same function (9 lists, 7.4a), check made NULL-safe.
create or replace function public.lp_library_versions(p_org uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o uuid := coalesce(p_org, public.my_org_id());
  out jsonb;
begin
  if auth.uid() is null then raise exception 'not signed in' using errcode = '42501'; end if;
  if o is null or not (public.is_super_admin() or o is not distinct from public.my_org_id()) then
    raise exception 'not your library' using errcode = '42501';
  end if;
  select jsonb_object_agg(t.name, coalesce(lv.version, 0)) into out
  from unnest(array['students','bookings','payments','seats','shifts','fee_plans','expenses',
                    'waitlist','announcements']) t(name)
  left join public.library_versions lv on lv.org_id = o and lv.table_name = t.name;
  return out;
end $$;

notify pgrst, 'reload schema';
