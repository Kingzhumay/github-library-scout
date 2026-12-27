-- 27 Dec: two small gaps.
-- 1) "Record Subscription" now saves in ONE transaction: the Income row (plan_history) and
--    the library's new expiry/plan go in together or not at all.
-- 2) Restore keeps the original receipt numbers. A payment that arrives with a valid,
--    unused invoice_no keeps it; otherwise the branch counter gives the next free one.
-- 3) Banner column accepts the new customisable templates ("t=tape;c=sun;s=mega;k=new").
--    Still only short a-z/0-9 text: the designs are drawn in the app, nothing is uploaded.
-- Safe to run twice.

create or replace function public.lp_record_subscription(
  p_org uuid,
  p_plan uuid,
  p_type public.plan_history_type,
  p_mode public.plan_history_mode,
  p_amount numeric,
  p_days int,
  p_start date,
  p_end date,
  p_note text default null,
  p_backfill boolean default false
) returns date
language plpgsql security definer set search_path = public as $$
declare cur date; new_expiry date;
begin
  if not public.is_super_admin() then
    raise exception 'LP_FORBIDDEN: only super admin can record subscriptions';
  end if;
  if p_days is null or p_days <= 0 then raise exception 'LP_BAD_DAYS'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'LP_BAD_DATES'; end if;
  if p_amount is null or p_amount < 0 or (p_mode <> 'free' and p_amount <= 0) then
    raise exception 'LP_BAD_AMOUNT';
  end if;
  if not exists (select 1 from public.plans where id = p_plan) then raise exception 'LP_BAD_PLAN'; end if;

  select plan_expiry into cur from public.organizations where id = p_org for update;
  if not found then raise exception 'LP_BAD_ORG'; end if;

  insert into public.plan_history(org_id, type, mode, amount, days, start_date, end_date, note, created_at)
  values (p_org, p_type, p_mode, p_amount, p_days, p_start, p_end, nullif(btrim(p_note), ''),
          -- Backfill: count the money in the month the plan started, not today.
          case when p_backfill and p_start < public.lp_today()
               then (p_start::timestamp + interval '12 hours') at time zone 'Asia/Kolkata'
               else now() end);

  -- Backfill never shortens a running plan.
  new_expiry := case when p_backfill and cur is not null and cur > p_end then cur else p_end end;
  update public.organizations set plan_expiry = new_expiry, plan_id = p_plan where id = p_org;
  return new_expiry;
end $$;

revoke all on function public.lp_record_subscription(uuid,uuid,public.plan_history_type,public.plan_history_mode,numeric,int,date,date,text,boolean) from public, anon;
grant execute on function public.lp_record_subscription(uuid,uuid,public.plan_history_type,public.plan_history_mode,numeric,int,date,date,text,boolean) to authenticated;

create or replace function public.trg_invoice_no() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; bno bigint; given int;
begin
  select branch_no into bno from public.branches where id = new.branch_id;
  -- Restore: keep a well-formed number nobody uses yet.
  if new.invoice_no ~ '^LIB[0-9]+-[0-9]{1,9}$'
     and not exists (select 1 from public.payments where invoice_no = new.invoice_no) then
    if new.invoice_no like 'LIB' || bno || '-%' then
      given := split_part(new.invoice_no, '-', 2)::int;
      insert into public.invoice_counters(branch_id, last_no) values (new.branch_id, given)
      on conflict (branch_id) do update
        set last_no = greatest(public.invoice_counters.last_no, excluded.last_no);
    end if;
    return new;
  end if;
  -- Normal: next number; skip any already taken (e.g. kept by a restore).
  loop
    insert into public.invoice_counters(branch_id, last_no) values (new.branch_id, 1)
    on conflict (branch_id) do update set last_no = public.invoice_counters.last_no + 1
    returning last_no into n;
    new.invoice_no := 'LIB' || bno || '-' || lpad(n::text, 4, '0');
    exit when not exists (select 1 from public.payments where invoice_no = new.invoice_no);
  end loop;
  return new;
end $$;

-- 3) Banner templates.
do $$ begin
  if to_regclass('public.announcements') is not null
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'announcements' and column_name = 'banner') then
    alter table public.announcements drop constraint if exists announcements_banner_check;
    alter table public.announcements add constraint announcements_banner_check
      check (banner is null or banner ~ '^[a-z0-9=;_-]{1,80}$');
  end if;
end $$;

notify pgrst, 'reload schema';
