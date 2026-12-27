-- 27 Dec: Super Admin can EDIT or REMOVE a wrong payment / subscription entry (plan_history)
-- in ONE transaction, from Analytics (Income history) or Payments.
--
-- Edit:   amount, mode, days, start date, note. End date = start + days - 1.
--         If the end date moves, the library's expiry and any LATER entries of the same
--         library move by the same number of days, so the chain of plans stays continuous.
-- Remove: deletes the entry. Optional "roll back expiry" (same rule as before: only when this
--         entry set the current expiry). If the entry came from an owner's UPI payment
--         (note "UTR …"), that request becomes "rejected" with the reason, the referral
--         discount it used is given back and the offer count goes down by one.
-- Analytics / Income totals read plan_history, so they follow automatically.
-- Every change is written to audit_log with the old (and new) values in `details`.
-- Safe to run twice.

alter table public.audit_log add column if not exists details jsonb;

create or replace function public.lp_edit_subscription_entry(
  p_id uuid,
  p_amount numeric,
  p_mode public.plan_history_mode,
  p_days int,
  p_start date,
  p_note text default null
) returns date
language plpgsql security definer set search_path = public as $$
declare h public.plan_history; o public.organizations; new_end date; shift int; after_row jsonb;
begin
  if not public.is_super_admin() then raise exception 'LP_FORBIDDEN'; end if;
  select * into h from public.plan_history where id = p_id for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  select * into o from public.organizations where id = h.org_id for update;

  if p_days is null or p_days < 1 or p_days > 1100 then raise exception 'LP_BAD_DAYS'; end if;
  if p_start is null then raise exception 'LP_BAD_DATES'; end if;
  if p_mode is null then raise exception 'LP_BAD_MODE'; end if;
  if h.type = 'free_trial' then
    p_mode := 'free'; p_amount := 0;
  elsif p_amount is null or p_amount < 0 or (p_mode <> 'free' and p_amount <= 0) then
    raise exception 'LP_BAD_AMOUNT';
  end if;

  new_end := p_start + p_days - 1;
  shift := new_end - h.end_date;

  update public.plan_history
     set amount = p_amount, mode = p_mode, days = p_days,
         start_date = p_start, end_date = new_end, note = nullif(btrim(p_note), '')
   where id = p_id;

  if shift <> 0 then
    update public.plan_history
       set start_date = start_date + shift, end_date = end_date + shift
     where org_id = h.org_id and id <> h.id and start_date > h.end_date;
    if o.plan_expiry is not null and o.plan_expiry >= h.end_date then
      update public.organizations set plan_expiry = plan_expiry + shift where id = h.org_id;
    end if;
  end if;

  select to_jsonb(x) into after_row from public.plan_history x where x.id = p_id;
  insert into public.audit_log(org_id, user_id, action, entity, entity_id, details)
  values (h.org_id, auth.uid(), 'subscription_entry_edited', 'plan_history', h.id,
          jsonb_build_object('before', to_jsonb(h), 'after', after_row, 'shift_days', shift));

  return (select plan_expiry from public.organizations where id = h.org_id);
end $$;

revoke all on function public.lp_edit_subscription_entry(uuid,numeric,public.plan_history_mode,int,date,text) from public, anon;
grant execute on function public.lp_edit_subscription_entry(uuid,numeric,public.plan_history_mode,int,date,text) to authenticated;

create or replace function public.lp_delete_subscription_entry(
  p_id uuid,
  p_rollback boolean default true,
  p_reason text default null
) returns date
language plpgsql security definer set search_path = public as $$
declare h public.plan_history; o public.organizations; latest date; new_expiry date;
        req public.payment_requests; reason text;
begin
  if not public.is_super_admin() then raise exception 'LP_FORBIDDEN'; end if;
  select * into h from public.plan_history where id = p_id for update;
  if not found then raise exception 'LP_NOT_FOUND'; end if;
  select * into o from public.organizations where id = h.org_id for update;
  reason := coalesce(nullif(btrim(p_reason), ''), 'Removed by Super Admin');

  delete from public.plan_history where id = p_id;

  if p_rollback and o.plan_expiry is not null and o.plan_expiry = h.end_date then
    select max(end_date) into latest from public.plan_history where org_id = h.org_id;
    new_expiry := coalesce(latest, h.start_date - 1);
    if new_expiry <> o.plan_expiry then
      update public.organizations set plan_expiry = new_expiry where id = h.org_id;
    end if;
  end if;

  -- Entry made by verifying an owner's UPI payment: undo that request too.
  if h.note ~ '^UTR [0-9]{12}' then
    select * into req from public.payment_requests
     where org_id = h.org_id and utr = substring(h.note from 5 for 12) and status = 'verified'
     for update;
    if found then
      update public.payment_requests
         set status = 'rejected', reject_reason = left(reason, 300), decided_at = now()
       where id = req.id;
      update public.referral_rewards
         set status = 'earned', used_request_id = null, used_at = null
       where used_request_id = req.id and status = 'used';
      if req.offer_id is not null then
        update public.offers set used_count = greatest(used_count - 1, 0) where id = req.offer_id;
      end if;
    end if;
  end if;

  insert into public.audit_log(org_id, user_id, action, entity, entity_id, details)
  values (h.org_id, auth.uid(), 'subscription_entry_deleted', 'plan_history', h.id,
          jsonb_build_object('before', to_jsonb(h), 'reason', reason,
                             'rollback', p_rollback, 'request_id', req.id));

  return (select plan_expiry from public.organizations where id = h.org_id);
end $$;

revoke all on function public.lp_delete_subscription_entry(uuid,boolean,text) from public, anon;
grant execute on function public.lp_delete_subscription_entry(uuid,boolean,text) to authenticated;

notify pgrst, 'reload schema';
