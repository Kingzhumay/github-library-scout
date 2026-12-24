# Database foundation (24 Dec 2026 add kiya)

**Status: likha aur locally test kiya, kisi Supabase par apply NAHI hua.** App code (UI) is step mein nahi badla.

## Files
| File | Kya hai |
|---|---|
| `supabase/migrations/20261224130000_librarypro_foundation.sql` | Original spec ke saare 18 tables + `invoice_counters`, enums, RLS helpers, har table par RLS, plan lock, plan limits, booking overlap, freeze, invoice numbers, computed views, sample plans/settings seed |
| `supabase/tests/foundation_rules.test.sql` | Rules ka test (transaction mein, end mein rollback). Pass hone par `ALL TESTS PASSED` |
| `supabase/seed_super_admin.sql` | Pehla super_admin banane ka one-time script (placeholders) |
| `supabase/optional/schedule_jobs.sql` | pg_cron: 90 din purane audit logs delete (02:00 IST) |

Local check: PostgreSQL 18 par Supabase jaisa stub (`auth.users`, `auth.uid()`, `authenticated` role) bana kar migration + test chalaye — sab pass. Real Supabase par apply karke test dobara chalana baaki hai.

## Jo database khud enforce karta hai
- `is_super_admin()`, `my_org_id()`, `my_role()`, `can_access_branch()`, `has_flag()` helpers. Super admin sab; owner sirf apni org ki branches; staff sirf `staff_permissions.branch_ids` + flags.
- **Plan lock:** students, bookings (+freezes), payments, seats, expenses, waitlist par insert/update/delete tabhi jab org suspended na ho aur `plan_expiry >= aaj (IST)`. Read chalu rehta hai. `org_status.is_locked` lock screen ke liye.
- **Plan limits:** branches, seats, shifts trigger se reject (`LP_LIMIT_*` error).
- **Booking:** same seat + overlapping dates + `slot_mask & other <> 0` reject (`LP_SEAT_OVERLAP`); Morning 1 + Evening 4 allowed. General (no seat) per shift `general_seats` tak (`LP_GENERAL_FULL`). Trial same rules. Student/seat booking wali branch ke hi hone chahiye.
- **Freeze:** days auto-calc (`to - from + 1`) aur booking `end_date` mein add; freeze delete karne par wapas.
- **Invoice:** branch-wise `LIB<branch_no>-0001`, atomic counter, baad mein change nahi ho sakta.
- **Views:** `booking_balances` (days_left, total_due, paid, balance_due — store nahi hota), `org_status`, `students_due_for_purge`.
- Profile: user sirf apni language / last_seen / must_change_password (true→false) badal sakta hai.
- `platform_settings.is_public` keys (admin contact, app URL) har signed-in user padh sakta hai.

## ASSUMPTIONS — owner se confirm karna
1. `plans.max_seats` = poori organization ke total seats (per branch nahi).
2. `plans.max_shifts` = per branch (max 4).
3. Booking status: `active | ended | left | cancelled`; freeze status nahi badalta. Seat tab tak booked jab tak End booking / Mark as left na ho — lekin overlap check dates par bhi chalta hai (active + overlapping dates). Agar owner chahe ki end_date nikalne ke baad bhi seat "occupied" dikhe, woh UI/view mein handle karein.
4. Staff: bookings/students/waitlist likhne ke liye `can_add_students`; seats/bookings padhne ke liye `can_view_seats`; payments padhne/lene ke liye `can_collect_fees`; payment edit/delete sirf owner.
5. General capacity check conservative hai: kisi bhi date overlap ko count karta hai (din-ba-din nahi).
6. Sample plan prices (299/499/799) sirf data hain — admin Plans screen se badlenge, code mein hard-code nahi.

## Abhi bhi nahi bana
Supabase connection, Auth/login, create-owner function, R2 photo function, kisi screen se real data, B2 backup, recycle-bin purge function.
