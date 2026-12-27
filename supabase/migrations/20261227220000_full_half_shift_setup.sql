-- 27 Dec: one-tap "Full shift / Half shift" for a branch that has no shifts yet.
--
-- A branch with no shifts stores every booking as slot_mask = 1 ("full day").
-- If the owner simply added two shifts, bit 1 would become the FIRST half and all old
-- full-day students would silently turn into "morning only". This function does it safely
-- in ONE transaction:
--   1. creates two half shifts (bit 1 = first half, bit 2 = second half),
--   2. turns every existing slot_mask = 1 booking / waitlist row / fee plan of that branch
--      into 3 (= both halves = full shift), so nothing changes for existing students.
-- Owner only, only when the branch has zero shifts, plan lock respected.
-- Safe to run twice.

create or replace function public.lp_setup_full_half_shifts(
  p_branch uuid,
  p_first_name text,
  p_first_start time,
  p_first_end time,
  p_second_name text,
  p_second_start time,
  p_second_end time
) returns int
language plpgsql security definer set search_path = public as $$
declare changed int;
begin
  if not (public.my_role() = 'owner' or public.is_super_admin())
     or not public.can_access_branch(p_branch) then
    raise exception 'LP_FORBIDDEN';
  end if;
  if not public.branch_writable(p_branch) then raise exception 'LP_LOCKED'; end if;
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

  -- trg_limit_shifts still checks the plan's max_shifts (raises LP_LIMIT_SHIFTS).
  insert into public.shifts (branch_id, name, start_time, end_time, bit) values
    (p_branch, btrim(p_first_name),  p_first_start,  p_first_end,  1),
    (p_branch, btrim(p_second_name), p_second_start, p_second_end, 2);

  update public.bookings set slot_mask = 3 where branch_id = p_branch and slot_mask = 1;
  get diagnostics changed = row_count;
  update public.waitlist  set shift_mask = 3 where branch_id = p_branch and shift_mask = 1;
  update public.fee_plans set slot_mask  = 3 where branch_id = p_branch and slot_mask  = 1;
  return changed;
end $$;

revoke all on function public.lp_setup_full_half_shifts(uuid, text, time, time, text, time, time) from public, anon;
grant execute on function public.lp_setup_full_half_shifts(uuid, text, time, time, text, time, time) to authenticated;
