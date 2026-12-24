# Agle Lovable agent ke liye — yeh poora padho, phir sirf EK step karo

Tum LibraryPro par kaam kar rahe ho: India ki study libraries ke liye phone-first PWA (owner: seats, students, bookings, fees; super admin: libraries, plans). Direction ek hi hai — neeche ki order follow karo, kuch naya mat socho.

## Pehle padho (is order mein)
1. `handoff/README.md` aur uske linked docs (01–04)
2. `handoff/05-database-foundation.md` — database foundation ab likha hua hai
3. `handoff/spec/prompt-1-original.txt` — detail ka source
4. `AGENTS.md`

## Kabhi mat todna
- **Lovable Cloud enable mat karo.** Owner apna free Supabase connect karega. Photos R2, backup B2.
- Existing design, pill navigation, languages (en/hi/hinglish), dark mode, TanStack Start stack waise hi rakho. Framework migrate mat karo.
- **Ek message = ek chhota step.** Step khatam → kya hua, kya test hua, agla step kya hai bata kar ruk jao. Owner ka credit budget chhota hai; poora app ek saath mat banao.
- Secrets/keys code ya repo mein nahi. Real data, prices, phone numbers invent mat karo.
- `supabase/migrations/20261224130000_librarypro_foundation.sql` ka schema base hai; badlav naye migration file mein karo, purani file edit mat karo.

## Agla step — yahin se shuru karo

**Ab agla: Step 7b — R2 photo upload** (agar owner ne R2 credentials Cloudflare mein daal diye hain), warna **Step 8 — Bookings + Fees**. Step 7 Students ho gaya (25 Dec).

**Step 1 — ✅ database hissa ho gaya (24 Dec):** Owner ka Supabase project `librarypro` (ref `zufwmnloxndgwajazpct`, region ap-south-1 Mumbai, Free) 24 Dec 2026 ko bana. SQL editor mein migration chala (Success), `foundation_rules.test.sql` → **ALL TESTS PASSED**, super_admin seed hua aur verify hua (1 profile, role super_admin, admin_contact_number set). Supabase GitHub integration is repo se linked hai — naya migration file push karne se woh production par auto-apply ho sakta hai, isliye migration hamesha naya file, test karke push karo. **App code abhi bhi Supabase se connected nahi** (env vars Cloudflare mein daalna + Step 2 baaki).

**Step 1 ka baaki hissa — env vars (owner kar raha hai):** `VITE_SUPABASE_URL` aur `VITE_SUPABASE_PUBLISHABLE_KEY` Cloudflare project ke environment variables mein (repo mein nahi). Phir Step 2.

~~Purana Step 1 text:~~
owner se unke Supabase project ka URL aur anon/publishable key secure tarike se lo (public client env vars). Service role key browser mein kabhi nahi. Phir owner ko bolo Supabase SQL editor mein yeh chalayein: migration file → `supabase/tests/foundation_rules.test.sql` (expect `ALL TESTS PASSED`) → `supabase/seed_super_admin.sql` (placeholders bhar ke). Agar owner abhi connect nahi kar sakta, toh Step 1 skip karke kuch fake mat banao — sirf yeh poochho.

## Uske baad ki order (ek-ek karke, har ek ke baad ruko)
2. ✅ **Login code likha (24 Dec):** `src/lib/supabase.ts` (browser-only client, `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY`), `src/lib/auth.tsx` (`fetchMyProfile`, `homeFor`, `RequireRole`, `signOut`), `/login` asli sign-in (`<mobile>@librarypro.app`), `/change-password` (must_change_password → false), `/app` owner/staff aur `/admin` super_admin gate, header logout = asli signOut, preview links hata diye. Build, typecheck, test pass. **Live Cloudflare par owner ke login se end-to-end check owner ko karna hai** (build variables set hone ke baad). Gate client-side hai; data RLS se protected.
3. ✅ **Hosting decided (24 Dec):** Cloudflare Worker + TanStack Start server functions. Detail `handoff/04-decisions.md`. Env vars Cloudflare mein, repo mein nahi.
4. ✅ **create-owner function (24 Dec):** `src/lib/create-owner.functions.ts` (TanStack `createServerFn`, service role sirf server par, caller ka token verify + `super_admin` check, auth user `<mobile>@librarypro.app` + organization + owner profile `must_change_password = true` + pehli branch "Main Branch" + audit_log; beech mein fail ho to sab undo). Add Library form (`LibraryDialog.tsx`) ab live: plans DB se, plan expiry date, loading/error, success par temporary password ek baar + Copy + WhatsApp share. Typecheck, build, tests pass. **Live Cloudflare par owner ko ek test library bana kar check karna hai.** Libraries list abhi nahi (Step 5).
   Purana text: sirf super_admin; service role server-side; random password (jaise Lib@48217) ek baar dikhao; `must_change_password = true`.
5. ✅ **Admin Libraries + Plans asli (24 Dec):** `/admin` Libraries list Supabase se (`organizations` + `plans(name, price)`, created_at desc, 30 per page, `count: exact`), card par naam, city, owner naam/mobile, plan, status (Active/Expired/Suspended — `org_writable` jaisa rule, IST date), expiry. Actions: View details, Suspend/Activate (confirm), Extend expiry (+30/+90/+180/+365 ya date). Changes audit_log mein (best effort). `/admin/plans` live: plan cards (₹ price, seat/branch/shift limits, hidden badge), Edit dialog (naam, price, limits, shifts 0–4, active). Helpers `src/lib/admin-data.ts` + tests. Add Library ke baad list refresh. RLS `super_admin_all` se allowed; koi naya migration nahi. **Live data par owner ko check karna hai.**
   Purana text: **Admin Libraries + Plans asli:** libraries list/create (org + owner), plan assign, expiry/suspend, plans edit. Lists 30 rows paginate, `select *` nahi, count queries `head: true`, TanStack Query staleTime 5 min, polling/realtime nahi.
6. ✅ **Owner setup (24 Dec):** `src/lib/branch-context.tsx` (BranchProvider: RLS se branches, active branch localStorage `lp.activeBranch`, role, plan limits + writable), header mein branch naam / >1 par switcher dropdown, avatar menu "Settings" → `BranchSettingsDialog` (naam, pata, default fee, general seats, UPI, WiFi naam+password `wifi_text` mein 2 lines, rules, reminder days) + Shifts section (max 4, bits 1/2/4/8 unique, add/edit/delete; delete sirf jab active booking us bit ko use na kare; `LP_LIMIT_SHIFTS` friendly message). `/app/seats` live: summary (total, booked, free, general used), All day + shift tabs, seat grid (free / booked / partial), seat dialog (booking details ya "vacant" + New Booking placeholder, delete agar booking nahi), Add seats (ek ya bulk prefix+range, existing skip, 50 ke batch, `LP_LIMIT_SEATS` message), `total_seats` seats count se sync. Plan expired/suspended par edits band. Helpers `src/lib/seat-helpers.ts`, `src/lib/branch-queries.ts`, tests `src/test/seat-helpers.test.ts`. Koi migration nahi. **Live owner login se check karna hai.**
7. ✅ **Students (25 Dec):** `/app/students` live: tabs Active / Left / Recycle bin, name ya mobile search (300ms debounce, PostgREST `ilike`), 30 per page (`count: exact`), card par initials avatar, exam, join date, tap-to-call. `StudentFormDialog` (`src/components/owner/StudentFormDialog.tsx`): add/edit naam, mobile (10 digit, +91 hata deta hai), target exam, pata, join date, edit par status Active/Left. Recycle bin: soft delete (`deleted_at`), Restore, "Delete forever" sirf `canPermanentlyDeleteStudent()` true hone par (bin mein ho aur `photo_path`/`thumb_path` khaali). Card par "X din mein hamesha ke liye hatega" (30 din, `students_due_for_purge` view jaisa). Automatic purge job abhi nahi. Plan locked ho to edits band; staff ke liye RLS `can_add_students` decide karta hai. Helpers `src/lib/student-helpers.ts`, query `src/lib/student-queries.ts`, tests `src/test/student-helpers.test.ts`. Teeno languages. Typecheck, build, vitest (22/22) pass. Koi migration nahi. **Live owner login se check karna hai.**
   7b. **R2 photo upload (baaki):** browser compression 480px WebP <40KB, thumb 96px <8KB, key `<org_id>/<branch_id>/<student_id>.webp`; permanent delete se pehle R2 objects delete.
8. **Bookings + Fees:** booking create/end/left/freeze, payment cash/UPI record, `booking_balances` view se balance, Fees badge = overdue count.
9. Baaki: Home analytics, expenses, announcements, backup, staff screens — owner se detail lo, invent mat karo.

## Har step ke end mein
`handoff/02-current-status.md` aur yeh file update karo (jo step ho gaya use ✅ karo, agla step upar likho), taaki agla agent seedha wahan se continue kare.
