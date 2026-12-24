-- First super_admin (run ONCE in the Supabase SQL editor, as the project owner).
-- 1. Supabase dashboard -> Authentication -> Add user:
--      email = <your-mobile>@librarypro.app, a strong password, "Auto confirm" ON.
-- 2. Replace the placeholder below with that mobile number and run:
insert into public.profiles (user_id, role, org_id, must_change_password)
select id, 'super_admin', null, false
  from auth.users where email = '<your-mobile>@librarypro.app'
on conflict (user_id) do update set role = 'super_admin', org_id = null;
-- 3. Set your contact number for the plan-lock screen:
update public.platform_settings set value = '<your-whatsapp-number>' where key = 'admin_contact_number';
