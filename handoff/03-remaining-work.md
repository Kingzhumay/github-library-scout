# Remaining work — ek saath implement nahi karna

Yeh future backlog hai, current execution checklist nahi. Original spec authoritative detail rakhta hai. Only next user-approved slice implement karein; later screens ki exact UX owner ke next prompt se lein.

## Suggested build order
1. **Chhota next UI slice:** Students list/Add Student form ka non-saving design (pichli recommendation, abhi approval nahi). Alternative: owner apna Supabase connection first choose kare.
2. **Architecture/connection:** owner's Supabase aur secret management, hosting target aur Edge Function location confirm. No Cloud activation. No fake connection/saving through browser storage.
3. **Database/security foundation:** below schema, tenant RLS, plan lock/limits, booking triggers, computed views, seed super admin and sample editable plans; rule tests with expected values from spec.
4. **Auth:** mobile internally `<mobile>@librarypro.app`; no public signup; super-admin-only owner creation, random password returned once, must_change_password, forced change, persistent session, role routing, staff authorization.
5. **Real Libraries/Plans:** persisted library/account creation, plan assignment, trials/expiry/suspension, limits and credential delivery templates. Never hard-code prices.
6. **Branch/shift/seat settings and Students:** real list/search/pagination, add/edit, private photos and import.
7. **Bookings/Fees:** regular/general/trial, shift/date collision enforcement, freeze, end/left actions, payment cash/UPI, views, branch invoice sequences, receipts/reminders. WhatsApp sending method/details still to define; no payment gateway.
8. **Remaining screens:** Owner Home analytics, Expenses, Announcements, Backup, Settings; admin Announce/Income; staff screens and permission management; waitlist/id cards per plan features. Detailed behavior not fully supplied yet, don't invent requirements.
9. **Operations:** B2 second backup, restore with plan gating, recycle bin purge (30 days incl. R2 photos), audit cleanup (90 days), live counts, production install/offline/update checks, deploy from GitHub after hosting decision. No domain yet.

## Schema not built (original specification)
`profiles`, `plans`, `organizations`, `branches`, `shifts`, `seats`, `students`, `bookings`, `booking_freezes`, `payments`, `expenses`, `waitlist`, `staff_permissions`, `plan_history`, `announcements`, `announcement_reads`, `audit_log`, `platform_settings`. See original spec for every column and enum; no migrations exist for these requirements in this handoff.

## Must enforce, not just display
- super_admin global access; owner only own organization's branches; staff assigned branches + flags in RLS.
- Active/not suspended plan required for specified writes; reads allowed on expiry; India-local date checks.
- Seat/branch/shift plan limits rejected in DB; shift bits 1/2/4/8; OR full day.
- Same-seat overlapping dates with intersecting masks rejected; morning 1 + evening 4 allowed. General no-seat capacity per overlapping shift; trial same checks.
- Days left computed, not stored; balance view `fee + locker_fee - discount - payments received`.
- Freeze extends end_date; seat remains booked until explicit End booking/Mark as left. Reconcile date-based conflicts with explicit active-seat rule before implementing availability.
- Atomic branch-wise invoice numbers like LIB1-0001, no duplicates.
- Private R2 URLs only for authorized org/plan, photo deletion coordinated with student purge.

## Inputs/choices still needed
Owner's Supabase project connection and service secrets; R2 bucket credentials; B2 backup credentials/setup; admin WhatsApp/contact number and public app URL; real editable plan prices/limits; later screen requirements; Cloudflare hosting/Edge Function choice. Do not put secrets into this repository.
