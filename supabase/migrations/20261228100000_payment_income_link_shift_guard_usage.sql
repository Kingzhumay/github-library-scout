-- 28 Dec: three fixes. Safe to run twice.
--
-- 1) Payment ↔ income link. A verified UPI request found its income entry only by the note
--    "UTR <utr>". If the note was edited, or the entry was removed by the old (pre-migration)
--    remove path, Payments → Edit/Remove showed "Couldn't find this payment's income entry".
--    Now plan_history.request_id links them for good (old rows are linked by UTR, then by
--    same library + amount + days within 15 minutes of verify). lp_fix_verified_request lets
--    the Super Admin re-link, re-create the missing income entry, or reject a verified
--    request that has no income entry.
-- 2) First shift guard. A branch with no shifts stores students as slot_mask = 1 (full day).
--    Adding the first shift by hand while students exist would quietly make them members of
--    that one shift (and "morning only" once a second shift is added). The database now
--    refuses that (LP_USE_QUICK_SHIFTS); the one-tap Full/Half setup still works.
-- 3) lp_platform_usage(): database size for the Super Admin's 70% warning card.

-- 1) ---------------------------------------------------------------------------------------
alter table public.plan_history
  add column if not exists request_id uuid references public.payment_requests(id) on delete set null;
create unique index if not exists plan_history_request_id_key
  on public.plan_history (request_id) where request_id is not null;

-- Backfill A: note still starts with the UTR.
update public.plan_history h
   set request_id = r.id
  from public.payment_requests r
 where h.request_id is null and r.status = 'verified'
   and h.org_id = r.org_id and h.note like 'UTR ' || r.utr || '%'
   and not exists (select 1 from public.plan_history x where x.request_id = r.id);

-- Backfill B: note was edited — same library, paid, same amount and days, made at verify time.
update public.plan_history h
   set request_id = r.id
  from public.payment_requests r
 where h.request_id is null and r.status = 'verified'
   and h.org_id = r.org_id and h.type = 'paid'
   and h.amount = r.amount_paid and h.days = r.days
   and r.decided_at is not null
   and abs(extract(epoch from (h.created_at - r.decided_at))) < 900
   and not exists (select 1 from public.plan_history x where x.request_id = r.id)
   and h.id = (select h2.id from public.plan_history h2
                where h2.org_id = r.org_id and h2.request_id is null and h2.type = 'paid'
                  and h2.amount = r.amount_paid and h2.days = r.days
                  and abs(extract(epoch from (h2.created_at - r.decided_at))) < 900
                order by abs(extract(epoch from (h2.created_at - r.decided_at))) limit 1);

-- Verify: same as before + saves request_id.
create or replace function public.lp_verify_payment_request(req uuid) returns date
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; o public.organizations; s date; e date;
        need numeric; rw record;
begin
  if not public.is_super_admin() then raise exception 'LP_NOT_ALLOWED'; end if;
  select * into r from public.payment_requests where id = req for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  if r.status <> 'pending' then raise exception 'LP_ALREADY_DECIDED'; end if;
  select * into o from public.organizations where id = r.org_id for update;

  need := r.referral_discount;
  if need > 0 then
    if need > public.lp_referral_available(r.org_id, r.id) then raise exception 'LP_REFERRAL_DISCOUNT'; end if;
    for rw in select id, amount from public.referral_rewards
               where referrer_org_id = r.org_id and status = 'earned' and used_request_id is null
               order by earned_at, created_at for update loop
      exit when need <= 0;
      update public.referral_rewards set status = 'used', used_request_id = r.id, used_at = now() where id = rw.id;
      need := need - rw.amount;
    end loop;
  end if;

  s := case when o.plan_expiry is not null and o.plan_expiry >= public.lp_today()
            then o.plan_expiry + 1 else public.lp_today() end;
  e := s + r.days - 1;
  update public.organizations set plan_expiry = e, plan_id = r.plan_id where id = r.org_id;
  insert into public.plan_history(org_id,type,days,amount,mode,note,start_date,end_date,request_id)
    values (r.org_id,'paid',r.days,r.amount_paid,'upi',
            'UTR ' || r.utr || case when r.referral_discount > 0
              then ' · referral −₹' || trim(to_char(r.referral_discount, 'FM999999990.##')) else '' end,
            s,e,r.id);
  if r.offer_id is not null then
    update public.offers set used_count = used_count + 1 where id = r.offer_id;
  end if;
  update public.payment_requests set status = 'verified', decided_at = now() where id = req;
  return e;
end $$;
revoke all on function public.lp_verify_payment_request(uuid) from public, anon;
grant execute on function public.lp_verify_payment_request(uuid) to authenticated;

-- Undo a verified request (used by remove-entry and by "reject" below).
create or replace function public.lp_unverify_request(p_req uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare req public.payment_requests;
begin
  if not public.is_super_admin() then raise exception 'LP_FORBIDDEN'; end if;
  select * into req from public.payment_requests where id = p_req and status = 'verified' for update;
  if not found then return; end if;
  update public.payment_requests
     set status = 'rejected', reject_reason = left(p_reason, 300), decided_at = now()
   where id = req.id;
  update public.referral_rewards
     set status = 'earned', used_request_id = null, used_at = null
   where used_request_id = req.id and status = 'used';
  if req.offer_id is not null then
    update public.offers set used_count = greatest(used_count - 1, 0) where id = req.offer_id;
  end if;
end $$;
revoke all on function public.lp_unverify_request(uuid, text) from public, anon;
grant execute on function public.lp_unverify_request(uuid, text) to authenticated;

-- Remove entry: same as before, but finds the request by request_id first, then by UTR note.
create or replace function public.lp_delete_subscription_entry(
  p_id uuid,
  p_rollback boolean default true,
  p_reason text default null
) returns date
language plpgsql security definer set search_path = public as $$
declare h public.plan_history; o public.organizations; latest date; new_expiry date;
        req_id uuid; reason text;
begin
  if not public.is_super_admin() then raise exception 'LP_FORBIDDEN'; end if;
  select * into h from public.plan_history where id = p_id for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  select * into o from public.organizations where id = h.org_id for update;
  reason := coalesce(nullif(btrim(p_reason), ''), 'Removed by Super Admin');

  req_id := h.request_id;
  if req_id is null and h.note ~ '^UTR [0-9]{12}' then
    select id into req_id from public.payment_requests
     where org_id = h.org_id and utr = substring(h.note from 5 for 12) and status = 'verified';
  end if;

  delete from public.plan_history where id = p_id;

  if p_rollback and o.plan_expiry is not null and o.plan_expiry = h.end_date then
    select max(end_date) into latest from public.plan_history where org_id = h.org_id;
    new_expiry := coalesce(latest, h.start_date - 1);
    if new_expiry <> o.plan_expiry then
      update public.organizations set plan_expiry = new_expiry where id = h.org_id;
    end if;
  end if;

  if req_id is not null then perform public.lp_unverify_request(req_id, reason); end if;

  insert into public.audit_log(org_id, user_id, action, entity, entity_id, details)
  values (h.org_id, auth.uid(), 'subscription_entry_deleted', 'plan_history', h.id,
          jsonb_build_object('before', to_jsonb(h), 'reason', reason,
                             'rollback', p_rollback, 'request_id', req_id));

  return (select plan_expiry from public.organizations where id = h.org_id);
end $$;
revoke all on function public.lp_delete_subscription_entry(uuid,boolean,text) from public, anon;
grant execute on function public.lp_delete_subscription_entry(uuid,boolean,text) to authenticated;

-- Fix a verified request whose income entry can't be found.
--   'link'   → find and link it (UTR note, then amount + days near verify time); null if none
--   'create' → link, or re-create the missing income entry (UPI, amount paid, placed after the
--              entries made before it) and make sure the library expiry covers it; never shortens it
--   'reject' → no income entry: move the request to Rejected, give back offer/referral
-- Returns the plan_history id (null for 'reject' or when nothing was found).
create or replace function public.lp_fix_verified_request(p_req uuid, p_action text, p_reason text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare r public.payment_requests; hid uuid; s date; e date;
begin
  if not public.is_super_admin() then raise exception 'LP_FORBIDDEN'; end if;
  if p_action not in ('link','create','reject') then raise exception 'LP_BAD_ACTION'; end if;
  select * into r from public.payment_requests where id = p_req for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  if r.status <> 'verified' then raise exception 'LP_NOT_VERIFIED'; end if;

  select id into hid from public.plan_history where request_id = r.id;
  if hid is null then
    select id into hid from public.plan_history
     where org_id = r.org_id and request_id is null and note like 'UTR ' || r.utr || '%'
     order by created_at desc limit 1;
  end if;
  if hid is null and r.decided_at is not null then
    select id into hid from public.plan_history
     where org_id = r.org_id and request_id is null and type = 'paid'
       and amount = r.amount_paid and days = r.days
       and abs(extract(epoch from (created_at - r.decided_at))) < 900
     order by abs(extract(epoch from (created_at - r.decided_at))) limit 1;
  end if;
  if hid is not null then
    update public.plan_history set request_id = r.id where id = hid and request_id is null;
    if p_action = 'reject' then raise exception 'LP_HAS_ENTRY'; end if;
    return hid;
  end if;

  if p_action = 'link' then return null; end if;

  if p_action = 'reject' then
    perform public.lp_unverify_request(r.id, coalesce(nullif(btrim(p_reason), ''), 'Removed by Super Admin'));
    insert into public.audit_log(org_id, user_id, action, entity, entity_id, details)
    values (r.org_id, auth.uid(), 'payment_request_unverified', 'payment_requests', r.id,
            jsonb_build_object('before', to_jsonb(r), 'reason', p_reason));
    return null;
  end if;

  -- create
  -- Start where the plan stood at verify time: after the last entry made before it
  -- (same chain verify used), never before the verify date.
  s := (coalesce(r.decided_at, now()) at time zone 'Asia/Kolkata')::date;
  select greatest(s, max(end_date) + 1) into s from public.plan_history
   where org_id = r.org_id and created_at < coalesce(r.decided_at, now()) and end_date is not null;
  s := coalesce(s, (coalesce(r.decided_at, now()) at time zone 'Asia/Kolkata')::date);
  e := s + r.days - 1;
  insert into public.plan_history(org_id,type,days,amount,mode,note,start_date,end_date,request_id,created_at)
    values (r.org_id,'paid',r.days,r.amount_paid,'upi','UTR ' || r.utr,s,e,r.id,coalesce(r.decided_at, now()))
    returning id into hid;
  update public.organizations set plan_expiry = e
   where id = r.org_id and (plan_expiry is null or plan_expiry < e);
  insert into public.audit_log(org_id, user_id, action, entity, entity_id, details)
  values (r.org_id, auth.uid(), 'subscription_entry_recreated', 'plan_history', hid,
          jsonb_build_object('request_id', r.id));
  return hid;
end $$;
revoke all on function public.lp_fix_verified_request(uuid, text, text) from public, anon;
grant execute on function public.lp_fix_verified_request(uuid, text, text) to authenticated;

-- 2) ---------------------------------------------------------------------------------------
create or replace function public.trg_first_shift_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('lp.quick_shifts', true), '') = 'on' then return new; end if;
  if not exists (select 1 from public.shifts where branch_id = new.branch_id)
     and (exists (select 1 from public.bookings  where branch_id = new.branch_id and slot_mask = 1)
       or exists (select 1 from public.waitlist  where branch_id = new.branch_id and shift_mask = 1)
       or exists (select 1 from public.fee_plans where branch_id = new.branch_id and slot_mask = 1)) then
    raise exception 'LP_USE_QUICK_SHIFTS';
  end if;
  return new;
end $$;
drop trigger if exists lp_first_shift_guard on public.shifts;
create trigger lp_first_shift_guard before insert on public.shifts
  for each row execute function public.trg_first_shift_guard();

-- Quick setup: same as before, tells the guard it is the safe path.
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
end $$;
revoke all on function public.lp_setup_full_half_shifts(uuid, text, time, time, text, time, time) from public, anon;
grant execute on function public.lp_setup_full_half_shifts(uuid, text, time, time, text, time, time) to authenticated;

-- 3) ---------------------------------------------------------------------------------------
create or replace function public.lp_platform_usage() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'LP_FORBIDDEN'; end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'libraries', (select count(*) from public.organizations where deleted_at is null),
    'students', (select count(*) from public.students));
end $$;
revoke all on function public.lp_platform_usage() from public, anon;
grant execute on function public.lp_platform_usage() to authenticated;

notify pgrst, 'reload schema';
