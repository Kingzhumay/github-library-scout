-- 28 Dec fixes: payment↔income link, first-shift guard, usage. Saves nothing (rollback). Ends with ALL TESTS PASSED.
\set ON_ERROR_STOP 1
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
insert into public.plans(id,name,price,max_seats,max_branches,max_shifts) values ('10000000-0000-0000-0000-000000000001','Pro',799,100,2,4);
insert into public.organizations(id,name,owner_name,phone,plan_id,plan_expiry) values ('20000000-0000-0000-0000-000000000001','Sucess','Poonam','9899631753','10000000-0000-0000-0000-000000000001', current_date+10);
insert into public.profiles(user_id,role) values ('00000000-0000-0000-0000-00000000000a','super_admin');
insert into public.profiles(user_id,role,org_id) values ('00000000-0000-0000-0000-00000000000b','owner','20000000-0000-0000-0000-000000000001');
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a',true);

-- payment: verify writes request_id
insert into public.payment_requests(id,org_id,plan_id,days,list_amount,discount,amount_paid,utr)
 values ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',30,799,50,749,'123456789016');
select public.lp_verify_payment_request('30000000-0000-0000-0000-000000000001');
do $$ begin assert (select count(*) from plan_history where request_id='30000000-0000-0000-0000-000000000001')=1, 'verify link'; end $$;
-- edit the note away -> link survives
update plan_history set note='changed' where request_id='30000000-0000-0000-0000-000000000001';
do $$ begin assert public.lp_fix_verified_request('30000000-0000-0000-0000-000000000001','link') is not null, 'link after note edit'; end $$;
-- simulate old-path delete (entry gone, request still verified)
delete from plan_history where request_id='30000000-0000-0000-0000-000000000001';
do $$ begin assert public.lp_fix_verified_request('30000000-0000-0000-0000-000000000001','link') is null, 'nothing to link'; end $$;
do $$ declare h uuid; begin h := public.lp_fix_verified_request('30000000-0000-0000-0000-000000000001','create');
  assert (select amount from plan_history where id=h)=749, 'recreated amount'; end $$;
-- reject refuses while entry exists
do $$ begin perform public.lp_fix_verified_request('30000000-0000-0000-0000-000000000001','reject'); raise exception 'should fail';
  exception when others then assert sqlerrm='LP_HAS_ENTRY', sqlerrm; end $$;
-- remove entry via RPC -> request rejected (found by request_id even with no UTR note)
update plan_history set note=null where request_id='30000000-0000-0000-0000-000000000001';
select public.lp_delete_subscription_entry((select id from plan_history where request_id='30000000-0000-0000-0000-000000000001'), true, 'test');
do $$ begin assert (select status from payment_requests where id='30000000-0000-0000-0000-000000000001')='rejected', 'rejected after remove'; end $$;
-- reject path for verified with no entry
insert into public.payment_requests(id,org_id,plan_id,days,list_amount,amount_paid,utr,status,decided_at)
 values ('30000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',30,799,799,'123456789017','verified',now());
select public.lp_fix_verified_request('30000000-0000-0000-0000-000000000002','reject','no money');
do $$ begin assert (select status from payment_requests where id='30000000-0000-0000-0000-000000000002')='rejected', 'reject'; end $$;

-- shifts guard
insert into public.branches(id,org_id,name,general_seats) values ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Main',10);
insert into public.students(id,branch_id,name) values ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','Arsh');
insert into public.bookings(branch_id,student_id,kind,slot_mask,start_date,end_date) values ('40000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','general',1,current_date,current_date+29);
do $$ begin insert into shifts(branch_id,name,start_time,end_time,bit) values ('40000000-0000-0000-0000-000000000001','Morning','06:00','12:00',1); raise exception 'should fail';
  exception when others then assert sqlerrm='LP_USE_QUICK_SHIFTS', sqlerrm; end $$;
select public.lp_setup_full_half_shifts('40000000-0000-0000-0000-000000000001','Morning','06:00','12:00','Evening','12:00','20:00');
do $$ begin assert (select slot_mask from bookings limit 1)=3, 'full'; assert (select count(*) from shifts)=2, '2 shifts'; end $$;
insert into shifts(branch_id,name,start_time,end_time,bit) values ('40000000-0000-0000-0000-000000000001','Night','20:00','23:00',4);
-- branch with no students: manual first shift ok
insert into public.branches(id,org_id,name) values ('40000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','B2');
insert into shifts(branch_id,name,start_time,end_time,bit) values ('40000000-0000-0000-0000-000000000002','Morning','06:00','12:00',1);
select public.lp_platform_usage();
select 'ALL TESTS PASSED';
rollback;
