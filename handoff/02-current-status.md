# Verified current status

24 December 2026 ko code inspect hua. Fresh browser capture mein eight views, language change, quick sheet, menu, dark/light mode aur library dialog exercise hue; page/console errors collect nahi hue. Screenshots demo UI hain, real accounts/data nahi.

## Bana hua
- React 19 + TypeScript + Vite + **TanStack Start/Router** + Tailwind 4 + shadcn/ui. Plain Vite SPA nahi.
- Design tokens, orange gradient, Plus Jakarta Sans, soft surfaces, dark mode, logo/icons.
- `/` → `/login`; mobile/password UI, password visibility, basic validation, WhatsApp contact link.
- `/app` owner shell; Home, Seats, Students, Fees tabs **placeholder pages**.
- `/admin` shell; Libraries page with empty state and preview notice. Plans, Announce, Income **placeholder pages**.
- Floating pill, raised orange plus, quick-actions sheet, admin sidebar at 1024px, header, avatar menu, languages.
- Library form: name, owner, mobile, city; plan/save disabled. Mobile page button, admin sidebar button aur admin quick action form open karte hain.
- PWA manifest, PNG/maskable icons, generated service worker config; preview/dev mein registration disabled.

## Update 24 Dec 2026 — database foundation
`supabase/migrations/20261224130000_librarypro_foundation.sql` mein poora schema, RLS, plan lock/limits, booking/freeze/invoice triggers aur views likhe gaye; `supabase/tests/foundation_rules.test.sql` local Postgres par pass. **Kisi Supabase par apply nahi hua, app abhi bhi database se connected nahi.** Detail: `05-database-foundation.md`. Agla step: `NEXT_PROMPT.md`.

## Update 24 Dec 2026 — Supabase live
Owner ka Supabase project `librarypro` (ref `zufwmnloxndgwajazpct`, region ap-south-1 Mumbai, Free) 24 Dec 2026 ko bana. SQL editor mein migration chala (Success), `foundation_rules.test.sql` → **ALL TESTS PASSED**, super_admin seed hua aur verify hua (1 profile, role super_admin, admin_contact_number set). Supabase GitHub integration is repo se linked hai — naya migration file push karne se woh production par auto-apply ho sakta hai, isliye migration hamesha naya file, test karke push karo. **App code abhi bhi Supabase se connected nahi** (env vars Cloudflare mein daalna + Step 2 baaki).

## Update 24 Dec 2026 — Cloudflare + login
Cloudflare Worker `librarypro-foundation` (librarypro-foundation.fm69375.workers.dev) GitHub `main` se auto-deploy hota hai; build `bun run build`, deploy `npx wrangler deploy`, root `wrangler.jsonc` ka name Worker se match karna chahiye. Supabase public values Cloudflare **build variables** mein (Vite build time par bake hote hain). Login/session/role routing/forced password change/logout code ho gaya (NEXT_PROMPT Step 2). Neeche ki list mein login wali purani baatein ab outdated hain.

## Update 24 Dec 2026 — Step 4 create-owner
Super admin ka Add Library form ab asli hai. Server function `src/lib/create-owner.functions.ts` (Cloudflare Worker secret `SUPABASE_SERVICE_ROLE_KEY`, kabhi browser mein nahi) caller ka Supabase session verify karta hai, sirf `super_admin` ko allow karta hai, phir owner ka auth user (`<mobile>@librarypro.app`, temporary password jaise `Lib@482173`), `organizations` row (plan + expiry), `profiles` (role owner, `must_change_password = true`), pehli branch "Main Branch" aur audit_log banata hai. Kisi step mein error ho to org aur auth user delete ho jaate hain. Form plans DB se padhta hai; success par credentials ek baar dikhte hain (Copy / WhatsApp). Teeno languages mein text. Typecheck, build, vitest pass; **live end-to-end test owner ko karna hai.** Schema mein profile par naam/mobile/primary_branch column nahi hain, isliye naam aur mobile `organizations` aur auth `user_metadata` mein rakhe; naya migration nahi bana. Libraries list abhi empty-state hai (Step 5).

## Update 24 Dec 2026 — Step 5 Admin Libraries + Plans
`/admin` (`src/routes/admin.index.tsx`) ab asli libraries list dikhata hai: `organizations` join `plans(name, price)`, newest pehle, 30 per page (Previous/Next), naam, city, owner naam + mobile (tap to call), plan, status badge (Suspended > Expired agar expiry nahi/beet gayi IST > Active), expiry. Empty state sirf 0 libraries par. Actions: View details dialog, Suspend/Activate (suspend par confirm), Extend expiry dialog (`src/components/admin/LibraryDialogs.tsx`). `/admin/plans` (`src/routes/admin.plans.tsx`) DB se saare plans (inactive bhi, "Hidden" badge), Edit dialog se naam/price/seat/branch/shift limits/active update; prices code mein hardcode nahi. Writes RLS `super_admin_all` se; audit_log best effort. Helpers `src/lib/admin-data.ts`, tests `src/test/admin-data.test.ts`. Teeno languages. Typecheck, lint, build, vitest (8/8) pass. **Live Supabase par click-through owner ko karna hai.** Koi migration nahi.

## Update 24 Dec 2026 — Step 6 Owner setup
`/app` ab `BranchProvider` (`src/lib/branch-context.tsx`) mein hai: branches RLS se (owner ki saari, staff ki assigned), active branch localStorage mein, plan limits aur writable (suspended/expiry) `organizations` + `plans` se. Header: ek branch → naam, kai → switcher. Avatar menu Settings → `src/components/owner/BranchSettingsDialog.tsx` (branch fields + Shifts). `/app/seats` (`src/routes/app.seats.tsx`) live grid, shift filter, summary, `src/components/owner/SeatDialogs.tsx` (add single/bulk, seat details, delete). Bookings sirf padhe jaate hain (Step 8 mein banenge). Staff ke liye settings read-only. Typecheck, lint, build, vitest (17/17) pass. **Live Supabase par owner se click-through baaki.** Koi migration nahi.

## Update 25 Dec 2026 — Step 7 Students
`/app/students` (`src/routes/app.students.tsx`) ab live hai: Active / Left / Recycle bin tabs, naam/mobile search, 30 per page, add/edit (`src/components/owner/StudentFormDialog.tsx`), status Active/Left, soft delete → recycle bin, restore, aur delete forever (sirf jab photo na ho — `canPermanentlyDeleteStudent()` in `src/lib/student-helpers.ts`). Delete forever par student ki bookings/payments bhi cascade se hat jaati hain (confirm dialog yeh batata hai). 30-din auto purge job abhi nahi hai. Photo upload (R2) Step 7b mein. Teeno languages. Typecheck, build, vitest (22/22) pass. Koi migration nahi. **Live Supabase par owner se click-through baaki.**

## Update 25 Dec 2026 — Step 8 Bookings + Fees
`/app/fees` (`src/routes/app.fees.tsx`) live: summary cards (baaki total = `booking_balances.balance_due > 0` ka sum, overdue/jaldi khatam count `days_left <= branch.reminder_days`, is mahine collected = `payments.paid_on >= mahine ki 1 tarikh`), tabs Pending dues (active + `balance_due > 0` ya `days_left <= 0`; naam, phone, seat, shift, baaki ₹, din badge; Collect fee + WhatsApp reminder) aur Payment history (invoice no, naam, date, Cash/UPI badge, amount, receipt share; mode filter, naam/mobile search, 30 per page). Dialogs `src/components/owner/BookingDialogs.tsx` (`OwnerActionsProvider` AppShell mein): **New booking** (student search picker, seat ya General, shift multi-select → `slot_mask`, start/end default 1 mahina, fee/locker/discount/abhi diya), **Collect fee** (student + active booking, amount = baaki, Cash/UPI, date, optional period; success par DB trigger wala `invoice_no` + WhatsApp share), **Freeze** (`booking_freezes` insert, trigger end_date badhata hai). Seat dialog: vacant seat → New booking (seat pre-selected); booked → Collect fee / Freeze / End booking / Mark as left (`status = ended/left`). Quick actions: Collect fee, New booking, Send reminders (→ /app/fees). Fees badge ab live count (`useAttentionCount`), placeholder 3 hata diya. `LP_SEAT_OVERLAP` / `LP_GENERAL_FULL` etc. friendly messages (`bookingErrorCode`). **Dhyan do:** `booking_balances` sirf payments ginta hai, isliye booking ke waqt "abhi diya" (token) amount `bookings.token_amount` mein bhi jaata hai aur ek payment row (invoice ke saath) bhi banti hai. Helpers `src/lib/booking-helpers.ts`, queries `src/lib/booking-queries.ts`, tests `src/test/booking-helpers.test.ts`. Teeno languages. Typecheck, build, vitest (30/30) pass. Koi migration nahi. **Live Supabase par owner se click-through baaki.** Staff ke liye booking/fee buttons abhi seat dialog mein sirf owner ko dikhte hain (Fees page RLS par chhoda).

## (Purana, 24 Dec — ab outdated) Jo complete nahi maana ja sakta
_Ye section login/DB se pehle ka hai; ab sahi status upar ke Update sections mein hai._
No real login/session/accounts/role authorization, database connection/schema/RLS, saved libraries/students/bookings/payments, uploads, backups, invoices or live counts. `Role = owner | admin` UI type actual backend `super_admin | owner | staff` role system nahi.

Sign-in valid fields par not-connected toast deta hai. Login preview links dono panels khol dete hain. Logout sirf login navigation hai, authenticated signout nahi. Header branch switch is preview, conditional multi-branch logic nahi. Menu items/owner quick actions mostly coming-soon toast hain.

**Made-up placeholders:** Main Branch, unread bell 2. WhatsApp URL mein admin phone number nahi. Library list ka empty state connected DB result nahi. PWA production install/offline behavior publish ke baad test karna bacha hai; preview checks installation prove nahi karte.

## Code map
| Area | Files |
|---|---|
| Shared layout | `src/components/layout/AppShell.tsx`, `AppHeader.tsx`, `PillNav.tsx`, `QuickActionsSheet.tsx` |
| Library form | `src/components/layout/LibraryDialog.tsx`, `src/routes/admin.index.tsx` |
| Owner branch/shifts/seats | `src/lib/branch-context.tsx`, `src/lib/branch-queries.ts`, `src/lib/seat-helpers.ts`, `src/components/owner/`, `src/routes/app.seats.tsx` |
| Students | `src/routes/app.students.tsx`, `src/components/owner/StudentFormDialog.tsx`, `src/lib/student-helpers.ts`, `src/lib/student-queries.ts` |
| Admin libraries/plans | `src/routes/admin.index.tsx`, `src/routes/admin.plans.tsx`, `src/components/admin/`, `src/lib/admin-data.ts` |
| Navigation definitions | `src/lib/nav.ts` |
| Routes | `src/routes/app*.tsx`, `admin*.tsx`, `login.tsx`, `index.tsx`, `__root.tsx` |
| Design | `src/styles.css`, `src/components/ui/`, `Logo.tsx` |
| Language | `src/lib/i18n.ts`, `src/locales/en.ts`, `hi.ts`, `hinglish.ts` |
| Theme | `src/lib/theme.ts` |
| PWA | `vite.config.ts`, `src/lib/register-sw.ts`, `public/manifest.webmanifest`, `public/icons/` |
| Existing test | `src/test/app-routing.test.tsx` (root route match, not full feature coverage) |

## Development
`bun install`, `bun run dev`, `bun run test --maxWorkers=2`. Preview dev server: http://localhost:8080. App is not published. Typechecking in this workspace uses platform build entries or `oj typecheck -b --noEmit`, not a manually substituted framework.

Existing commits: frontend foundation `4e826dd`, active-tab fix `56aef20`, library preview `ea900b9`, initial three handoff screenshots `b6d7b29`. This step adds documentation and fresh screenshots only.

## Update 25 Dec 2026 — Step 9 Home dashboard + Expenses
Home (`src/routes/app.index.tsx`) placeholder se live dashboard bana: metric cards (occupancy current shift ke hisaab se, IST time; active students; is mahine collection; pending ₹ + count), quick actions, 3 din due list + WhatsApp, aaj ke payments, plan expiry banner + Super Admin UPI dialog (`src/components/owner/HomeDialogs.tsx`). `/app/expenses` (`src/routes/app.expenses.tsx`) naya: summary, category breakdown, chips filter, add/delete, date-grouped 30 per page; plan mein `expenses` feature na ho to upgrade card. Avatar menu Expenses ab is screen par jata hai. `branch-context` ab `plan_expiry` aur `expenses` flag bhi deta hai. Typecheck, build, vitest 36/36 pass. Koi migration nahi. **Live Supabase click-through baaki.** RLS: owner ko `has_flag` hamesha true; staff ko `can_view_expenses` chahiye.


## Update 25 Dec 2026 — Step 10 Super Admin Income + Announcements
- `/admin/income`: revenue cards, receiving UPI card, Record Subscription / Extend Plan dialog (`plan_history` insert + organization `plan_expiry`/`plan_id` update), 30-row payment history.
- `/admin/announce`: create (title, message, all/trial/expired, pinned, optional expiry) and delete announcements.
- Header bell for owner/staff shows real unread count and opens an announcements sheet; opening it marks all shown items read. Super admin bell opens `/admin/announce`.
- Typecheck, build, 43/43 tests pass. No migration. Not yet checked with a live login.
- Known gap: the two writes in Record Subscription are separate calls; if the second fails, the history row exists but expiry is unchanged (re-save via Libraries → Extend).

## Update 25 Dec 2026 — Step 7b R2 student photos
- Student form: Camera / Gallery photo, browser mein 480px WebP < 40 KB + 96px thumb < 8 KB.
- Server functions (`src/lib/student-photo.functions.ts`): signed upload/read URLs aur delete; caller ka session + RLS + plan lock check. Bucket private.
- Student list mein thumbnail, load na ho to initials.
- Recycle bin "Delete forever" ab photo wale students ke liye bhi chalta hai (pehle R2 objects, phir row).
- Owner ko karna hai: R2 bucket, API token, 4 Worker secrets, CORS rule — `handoff/06-r2-photos.md`.
- Typecheck, build, 46/46 tests pass. Koi migration nahi. Live R2 ke saath test nahi hua.
- (Step 8 pehle hi ho chuka tha.)

## Update 25 Dec 2026 — Step 11 Owner Analytics
- `/app/analytics` (avatar menu → Analytics): This Month / Last Month / Last 3 / Last 6 Months filter, branch name, Refresh button.
- Cards: net profit (payments − expenses, green/red), Cash vs UPI %, average revenue per booked seat, new admissions vs students left.
- Reports: 6-month collection vs expenses bars, today's shift-wise occupancy (bits 1/2/4/8), target exams of active students.
- Gate: plan `features.analytics === false` shows a locked card (missing key = allowed); staff need `staff_permissions.can_view_analytics`. RLS still hides payments/expenses from staff without `can_collect_fees` / `can_view_expenses`.
- "Students left" has no leave date in the schema, so it counts distinct students with a booking marked `left` that overlaps the period.
- One fetch of 6 months of rows (only needed columns, max 10,000 rows each), staleTime 5 min, no polling.
- Typecheck, build, 60/60 tests pass. No migration. Not yet checked with a live login.
- Agla: Step 12 — owner se prompt lena hai.

## Update 25 Dec 2026 — Step 12 Staff + bug-fix pass
- Staff management `/app/staff` (sirf owner, plan `features.staff`). Server fns `src/lib/create-staff.functions.ts` service role key se (Worker secret `SUPABASE_SERVICE_ROLE_KEY`, pehle se create-owner ke liye set). Staff ki branches aur 5 permissions `staff_permissions` mein; UI permission ke hisaab se tabs/actions chhupata hai, asli rok RLS.
- Bug fixes: fee dialog dates (saaf labels, box ke andar), invoice PDF download, seat par photo, seat move + same seat par doosra student, bottom nav mein Analytics.
- Verified: typecheck, build, 68/68 tests. Live owner/staff login se click-through baaki.
- Limits: staff remove = permissions + profile + auth user delete (unke banaye records rehte hain). Seat move sirf same branch ke andar. PDF browser mein banta hai (server par store nahi).

## Update 25 Dec 2026 — Design pass (colour themes, nav, photo viewer)
- Colour theme: avatar menu → 5 swatches (Orange default, Blue, Green, Purple, Rose). `data-accent` on `<html>`, saved in localStorage `lp-accent` (`src/lib/theme.ts`), tokens in `src/styles.css` end. Primary buttons/chips/active tabs ab theme colour mein (pehle black/white); light + dark dono mein halka tint.
- Bottom bar: saare tabs barabar width, "+" ab bar ke upar right side floating (koi label kat-ta nahi). Active tab theme colour pill.
- Home: rangeen stat cards (occupancy theme, students blue, collection green, pending red), aaj ke payments green "+₹" + UPI/Cash chip, due-soon rows mein din ka badge, WhatsApp green button.
- Student photo: avatar tap → full photo viewer (sirf khulne par full photo mangata hai; thumbnail blur placeholder). Naye uploads ka thumbnail 128px (pehle 96) aur original se banta hai — sharp dikhega. Purane thumbnails dobara upload karne par hi badlenge.
- Typecheck, build, 68/68 tests. Live phone par visual check baaki.

## Update 25 Dec 2026 — Double-count fix (left / re-booked students) + UI fixes
- Problem (owner test): student booked + paid, marked left, booked again + paid again → Collected/Analytics showed ₹2,400, pending ₹1,200, "Students left −1".
- **Carry-forward, no double counting:** `src/lib/credit-helpers.ts` (pure, tested) + `src/lib/credit-actions.ts`. Unused paid money on a left/ended/cancelled booking = paid − pro-rata used days (today not counted, so same-day leave = full credit). New booking dialog shows "₹X paid earlier is not used yet" (owner only) and **moves the existing payment rows** to the new booking (same invoice + paid-on date; only a partial carry splits the last row, cut part gets a new invoice no. with original date). Collect fee dialog has "Use ₹X for this booking" for bookings already made.
- **Repeat booking warning:** same student with an active booking on overlapping dates → amber warning + tick-box before saving.
- **Mark as left = dialog** (`LeaveDialog`): paid / used days / unused. "Keep the money" (credit for return) or "Refund now" (owner): refund deletes/reduces payment rows, so Collected shows only money kept.
- **Delete payment** (owner, Payment history, confirm) for wrong/test entries.
- Analytics "Students left" ignores students who have an active booking now (rejoined).
- UI: Home stat-card bubbles removed; date inputs stack on phones + picker icon fixed size; Fees "N days left" badge no longer wraps.
- No migration (uses existing owner update/delete RLS on payments). Typecheck, build, 80/80 tests. Live owner click-through baaki.

## Update 25 Dec 2026 (2) — Simple words, wrong/test entry, WhatsApp, photo
- **Seat panel:** "End booking" + "Mark as left" merged into one **Free the seat / Seat khaali karo** button → dialog asks why: *Time is over* (status ended), *Student left in the middle* (status left + keep/refund), *Wrong or test entry* (owner: deletes the booking's payments, status cancelled, optional student → recycle bin when no other bookings). One-line help under the buttons.
- **Freeze renamed** to Pause (holiday) / Chhutti with plain help text (keys unchanged: `fees.freeze*`).
- **Analytics → "Wrong or test entry?"** card (owner, writable): lists bookings that started in last 30 days → Remove opens the same dialog on *Wrong entry*. Collected, admissions and left counts drop it.
- **WhatsApp:** `whatsappNumber()` fixes numbers saved as 0…/+91…/0091…, invalid ones open the contact picker (row shows a warning). Paid-but-ending rows send `fees.renewMsg` instead of "₹0 due". Fees → Pending dues has a green one-by-one reminder queue; "sent" is remembered per device per day (`src/lib/reminder-log.ts`, localStorage). Quick action still opens Fees.
- **Photo bug:** viewer opened behind the seat dialog (z-50 vs z-70). `DialogContent` now takes `overlayClassName`; viewer uses z-[85]/z-[90].
- **Super admin on laptop:** main + header widen to `lg:max-w-6xl` (was capped at 3xl next to the sidebar).
- No migration. Typecheck, build, 80/80 tests. Not clicked through live.

## Update 25 Dec 2026 (3) — Professional names, Help, Refunds
- **Pause (Chhutti) button removed** from the seat panel (fees are monthly). `FreezeDialog`/`booking_freezes` code stays but nothing opens it.
- **"Free the seat" → "Close booking"** (hi: बुकिंग बंद करें). Reasons renamed: *Plan completed* / *Discontinued early* / *Incorrect entry*; confirm buttons *Close booking* / *Delete entry*. "Keep the money" → *Keep as credit*.
- **Help:** avatar menu → Help (`HelpDialog`, short line per feature). ⓘ `HelpTip` popovers on the seat panel, Fees → Payment history, Analytics Corrections and Refunds.
- **Refund / remove a payment** (`PaymentFixDialog`, owner): Fees → Payment history ↺ button (replaces the trash icon) and Analytics → Corrections → "Refund / remove payment" (last 30 days). Refund = full or part amount back (row reduced or deleted). Remove = marked paid by mistake (row deleted). Collected, Net profit, Home and Fees update at once.
- **Refund log:** new migration `supabase/migrations/20261225120000_refunds.sql` → `public.refunds` (kind `refund` | `correction`, RLS like payments: read needs `can_collect_fees`, owner-only insert/delete, plan lock). Written by payment fix, Close booking → Discontinued → Refund now, and Incorrect entry (as correction). Idempotent SQL.
- **Analytics → Refunds card:** refunded total + count, wrong payments removed, last 10 lines for the chosen range. Until the migration runs the card shows a "database update pending" note and refund/remove still work (just not logged).
- Typecheck, build, 81/81 tests. Live click-through baaki. **Owner:** confirm the migration applied in Supabase (or run the file in SQL editor).

## Update 25 Dec 2026 (4) — New admission, Plans & shifts, receipts
- **New admission** (`src/components/owner/NewBookingDialog.tsx`, replaces the old BookingDialog; opened by `openBooking(seatId?, student?)`): one screen with student tiles (photo, name, mobile) + "New student" tile → student form (photo, joined date) → back with the student selected; plan tiles; seat list showing Free / Free: <shifts> / Full; shift tiles incl. **Full day** (needs a seat = reserved); taken shifts greyed with the holder's name; dates auto from plan or **Custom dates**; fee, locker, discount, paid now, Cash/UPI with **UPI QR for the exact amount**.
- **Bug fixed:** second student on a seat whose morning is taken — shifts used to default to all shifts (DB overlap error). Now only the free shifts are preselected.
- **Paid trial:** per-day fee (default ₹50 × days). When the same student later books a monthly plan, "Adjust trial fee" ends the trial today and **moves** its payment rows to the new booking (no double count).
- **Plans & shifts page** `/app/plans` (avatar menu, owner): own plans (monthly: months + fee; trial: days + per-day fee; optional locker fee and shifts; show/hide), UPI ID + QR preview, shifts editor (now blocks overlapping shift times). Until the plans migration runs, admission shows built-in 1/2/3/6 months (branch default fee × months) + ₹50/day trial.
- **Migration** `supabase/migrations/20261225140000_fee_plans.sql` → `public.fee_plans` (RLS like shifts). Idempotent. Owner must confirm it applied.
- **Add student** (Students page + quick action) has "Book a seat now" (on by default) → opens admission with the student.
- **Students list:** chips per student: Paid, Due, Seat, Locker, Till.
- **Receipt after payment** (`ReceiptPanel`, Collect fee and admission): formatted WhatsApp message (invoice, amount, plan, seat, shift, valid dates, locker, balance) + PDF made on the device (jsPDF). "Send PDF + message" uses the phone share sheet; on laptops it downloads the PDF and opens WhatsApp with the text. No upload, no server load.
- New dependency: `qrcode` (loaded only in the browser). 92/92 tests, typecheck, build OK. Live click-through not done.

## Update 25 Dec 2026 (5) — Library logo, Add library page, plan features, admin QR
- **Add library** is now a full-screen mini page (desktop: wide dialog): logo/photo, details, **plan tiles with "What's included"** (seats, branches, shifts, staff, expenses, waitlist, ID cards, backup), expiry quick buttons (+30/90/180/365 from today), sticky Save bar.
- **Library logo**: `organizations.logo_url` (small data URL ≤ 200 KB, compressed to 256px in the browser). Migration `supabase/migrations/20261225150000_library_logo.sql` (idempotent). Set in Add library or library details; shown in the admin library list and in the owner/staff app header. If the column is missing, pages keep working and saving shows "migration pending".
- `createOwner` server fn now also returns `orgId` (logo saved right after creation).
- **Admin Plans page**: each card shows "What's included"; edit dialog has feature toggles (writes `plans.features`).
- **Super Admin QR** `public/admin-upi-qr.jpg` with "Scan to pay" above the UPI ID on Income → receiving card and on the owner's "Pay Super Admin" dialog.
- **Bug fixed**: Staff login created dialog — "Share on WhatsApp" button was cut off on phones; buttons now stack on small screens.
- Not built: the pasted Step 13 (waitlist + ID cards) prompt — waiting for the owner to confirm.

## Update 25 Dec 2026 (6) — Step 13B, 13C-1, 13C-2
- 13B: app download button, super admin password reset, delete wrong subscription entry, read-only "Dashboard dekho". No migration.
- 13C-1: Add library / Extend expiry save the payment to Income (`plan_history`) automatically. No migration.
- 13C-2: Clock timer ("12 din baaki" / "3 ghante baaki" / "Khatam", IST) on admin library cards and in the owner header; amber within 7 days, red when expired. Open app turns read-only at IST midnight on its own (`branch-context` re-checks every minute; DB already blocks writes). Expired banner on every owner page → "Renew karo" (opens Pay Super Admin dialog until Step 13D). No migration. 118/118 tests, typecheck, build. Not clicked through live.
- 13C-3: Delete library (type name → recycle bin, 30-day restore, then delete forever incl. logins + R2 photos). **New migration** `20261225160000_library_soft_delete.sql` (`organizations.deleted_at`, `org_writable` also checks it). Owner must confirm it applied in Supabase. SQL test `supabase/tests/library_delete.test.sql`. 123/123 tests, typecheck, build. Not clicked through live.
- 13D-1 (DB only): **new migration** `20261225170000_offers_payment_requests.sql` (offers, payment_requests with unique 12-digit UTR, `lp_verify_payment_request`). Owner must confirm it applied in Supabase. Test `supabase/tests/payment_requests.test.sql`.
- 13D-2a: pricing helper `src/lib/subscription-pricing.ts` (offer rules, best offer, final amount, 12-digit UTR check, 30-day default, WhatsApp text to Super Admin in 3 languages) + tests. Lint cleaned up (0 errors, 0 warnings). No migration. 135/135 tests, typecheck, build.
- 13D-2b: Super Admin Offers page `/admin/offers` (nav after Plans): status chips Running/Scheduled/Used up/Ended/Off, create/edit dialog (%/₹, plans, dates, max uses, on/off), delete with confirm, "Database update needed" card until the 13D-1 migration runs. Helpers `src/lib/offer-helpers.ts` + tests. No migration. 148/148 tests, typecheck, build, lint clean. Not clicked through live.
- 13D-2c: Owner Subscription page `/app/subscription` (menu → Subscription): plan choice, best running offer, amount to pay, new expiry, UPI QR + pay link with amount, 12-digit UTR → `payment_requests` (pending), WhatsApp message to Super Admin, own payment history. Renew buttons open it for owners. No migration. 154/154 tests, typecheck, build, lint clean. Not clicked through live.
- 13D-2d: Super Admin Payments page `/admin/payments` (tab after Libraries, red badge = pending count on pill nav + sidebar): tabs Pending (oldest first) / Verified / Rejected, 30 per page. Card: library, owner, mobile, city, amount paid, UTR + copy, plan + days, list price, offer discount, sent time, current expiry → new expiry. Verify = confirm (check bank/UPI first) → `rpc('lp_verify_payment_request')` (extends plan, Income row, offer use). Reject = reason 3–200 chars (2 quick reasons) → update only while still pending. Afterwards "Tell owner on WhatsApp" with a ready message. Already-decided → friendly message + refresh. Before 13D-1 migration: "Database update needed" card. No migration. 160/160 tests, typecheck, build, lint clean. Not clicked through live.
- 13E-1 (DB only): **new migration** `20261225180000_referrals.sql`: referral code per library, `referred_by` (Super Admin / server only, once, no self or same phone, not after a paid entry), `referral_rewards` (₹100 pending → earned on the referred library's first paid entry → used on the referrer's verified payment), `payment_requests.referral_discount` (checked on insert + verify), `lp_my_referrals()`. Owner must confirm it applied in Supabase. SQL test `supabase/tests/referrals.test.sql`. No UI yet. 160/160 tests, typecheck, build.
- Next: 13E-2 (join link + referral code in Add library), then 13E-3/4/5.

**25 Dec (Step 13E-2 + owner's own QR + seat/student timers):**
- **13E-2 referral join:** public page `src/routes/join.tsx` (`/join?ref=CODE`, no login). Shows "Invited by <library>" when the code is real (server fn `src/lib/join.functions.ts` `getJoinInfo`: service role, returns only the Super Admin's public contact number + referrer library name). Form: library, owner, mobile, city, code → opens WhatsApp to the Super Admin with the details + a link `/admin?join=1&ref=…&lib=…&owner=…&mobile=…&city=…`. Nothing is saved from this page. On `/admin` that link opens Add library already filled (AppShell auto-opens, `LibraryDialog` fills once and strips the params). Add library has "Referral code (optional)". `create-owner.functions.ts` checks the code (live library, different phone → `LP_REFERRAL_INVALID` / `LP_REFERRAL_SELF`) before creating anything and inserts the org with `referred_by` (DB trigger checks again and creates the ₹100 pending reward). Helpers `src/lib/referral-helpers.ts`, tests `src/test/referral-helpers.test.ts`. If the super admin isn't signed in, login loses the link details — tell them to sign in first, then tap the link again.
- **Owner's own UPI QR (owner asked):** Plans & shifts → "Your UPI QR" → "Upload my QR" (photo/screenshot of PhonePe/GPay/Paytm/bank QR). QR is read on the phone with `jsqr` (lazy loaded, `src/lib/read-qr.ts`), nothing uploaded. Text saved in **NEW column `branches.upi_qr`** (migration `supabase/migrations/20261225190000_branch_upi_qr.sql`, idempotent, check: ≤1000 chars and starts `upi://pay?`), UPI ID inside it saved to `upi_id`. `UpiQr` draws the same QR again from that text with the amount added (`upiPayFromQr`; signed merchant QRs with `sign=` stay exactly as they are). Change QR / Remove. Typing a different UPI ID (Plans page or Branch settings) clears the uploaded QR so they never point to two accounts. Before the migration runs, branches load without the column and the section says "needs a database update". Helpers `src/lib/upi-qr.ts`, tests `src/test/upi-qr.test.ts`, SQL test `supabase/tests/branch_upi_qr.test.sql`.
- **Timers (owner asked, like his screenshot):** seat tile shows every student on that seat (one per student, morning shift first, `seatPeople` in `seat-helpers.ts`) — 2 photos side by side, each with its own small timer under it ("30d" → "5h" on the last day → "20m"; amber within the branch's reminder days, red when over); 3+ → "+N". One student → one timer. Students list card has the same timer chip ("12 days left") next to "Valid till". `src/components/owner/StudentTimer.tsx`, uses the shared 1-minute ticker (`expiryLeft`), no network.
- Checks: 24 files / 172 tests, typecheck, lint clean, build; all 5 SQL tests pass on local Postgres (new migration applied twice). **Not clicked through live. Owner must confirm `20261225190000_branch_upi_qr.sql` (and 13E-1 referrals) applied in Supabase.**

Agla: Step 13E-3 (referral discount on the Subscription page).

## Update 25 Dec 2026 — Step 13E-3 referral discount on Subscription
- Owner Subscription page: earned referral ₹ (`lp_referral_available`) shows as a tick-box (default on) and a green "Referral discount applied − ₹X" line; total = list − offer − referral, never below ₹1 (DB needs `amount_paid > 0`). Sent as `payment_requests.referral_discount` only when > 0.
- DB refusal (`LP_REFERRAL_DISCOUNT`) → friendly message + refetch. WhatsApp text to Super Admin includes the referral line.
- Super Admin Payments: card and Verify dialog show plan price, offer and referral discount; list falls back to the old columns before the 13E-1 migration.
- Helpers in `src/lib/subscription-pricing.ts` (`referralUse`, `MIN_PAY`, `isMissingReferral`, `isReferralRefused`), `src/lib/payreq-helpers.ts` (`PAYREQ_FIELDS_BASE`). Tests `src/test/referral-discount.test.ts`.
- Checks: 180 tests, typecheck, lint, build, 5 SQL tests + owner insert check on local Postgres. No migration. Not clicked through live.
- **Live DB (checked 25 Dec night with the public key, read-only):** migrations `20261225160000`, `20261225170000`, `20261225180000`, `20261225190000` are NOT applied. Owner must run them in the SQL Editor in that order.

## Update 25 Dec 2026 — Step 13E-4a owner "My referrals" page
- New `/app/referrals` (account menu, owner only): referral code + copy, `/join?ref=CODE` link + copy, Share on WhatsApp / Share, counts (joined, waiting, ₹ ready), "use on subscription" link, how-it-works, and the `lp_my_referrals()` list with status badges and dates.
- Super Admin view-as reads `referral_rewards` directly (RPC is owner-only). Before the 13E-1 migration the page shows a "database update pending" note.
- Checks: 187 tests, typecheck, lint, build; owner read of code + list + available checked on local Postgres. Not clicked through live.
- Next: 13E-4b Super Admin referrals list.

## Update 25 Dec 2026 — Step 13E-4b Super Admin referrals list
- New `/admin/referrals`: laptop sidebar item (not in the phone bottom bar, which keeps 6 tabs; phone uses the account menu). Shows who referred whom, status, ₹ reward and earned/used dates, with totals (referrals, waiting, ₹ not used yet, ₹ used), status filter chips and search (library names, city, code, phone).
- Reads `referral_rewards` joined to both organizations. Before the 13E-1 migration it shows "Database update needed".
- Checks: 191 tests, typecheck, lint, build; FK names and columns checked on local Postgres. No migration. Not clicked through live.
- Next: 13E-5 footer/polish, then Step 14 (spec needed).

## Update 26 Dec 2026 — Step 13E-5 footer/polish
- `SiteFooter` on login, `/join`, `/privacy`, `/terms`: WhatsApp support (Super Admin's public number, hidden when not set), Privacy · Terms, credit "Designed & built by Team Pixel Domain Lab" with website / email / Instagram, "© year LibraryPro · Version date (sha)".
- New public pages `/privacy` and `/terms` (`LegalPage`, text in `legal.*`, three languages). Text only describes what the app really does; owner must review it.
- Version from `vite.config.ts` `define.__APP_VERSION__` (build date + Cloudflare `WORKERS_CI_COMMIT_SHA`), read via `src/lib/app-info.ts`.
- Login "Forgot password" WhatsApp now opens the Super Admin's chat (`useSupportContact`). Account menu ends with Privacy · Terms · version · maker credit.
- Checks: 28 files / 194 tests, typecheck, lint, build; local phone-size screenshot. No migration. Not clicked through live.
- Next: Step 14 (B2 backup, import, recycle-bin purge), spec from owner first.

## Update 26 Dec 2026 — Step 14A manual backup
- Owner spec (26 Dec): backup sirf button se (B2 nahi); auto-purge sirf deleted students (+ photos) with 10/5/2 din pehle in-app reminder; import mein tables select / select all.
- Menu → Backup: owner `/app/backup` (apni library), Super Admin `/admin/backup` (saari libraries). Ek JSON file phone par download (`src/lib/backup.ts`, `BackupPanel.tsx`). RLS se padhta hai, missing tables skip. Photos file mein nahi.
- 29 files / 201 tests, typecheck, lint, build pass. Koi migration nahi. Live login se check baaki.
- Next: Step 14B auto-purge + reminders, phir 14C import. Detail `NEXT_PROMPT.md`.

## Update 26 Dec 2026 — Step 14B recycle-bin auto-purge + reminders
- Deleted students 30 din baad apne aap hamesha ke liye hatte hain, R2 photo + thumb ke saath (`purgeDueStudents`, `src/lib/purge-students.functions.ts`). Cron nahi: app khulne par din mein ek baar (owner/staff → apni library, Super Admin → saari). Photo na hat sake to student rakha jata hai. Deleted libraries skip.
- Owner ko 10, 5, 2 din pehle in-app reminder: banner + bell card, "Backup lo" → `/app/backup`. Is phone par baad ka backup ho to reminder nahi.
- 30 files / 208 tests, typecheck, lint, build pass. Koi migration nahi. Live login se check baaki.
- Next: Step 14C import (select / select all). Detail `NEXT_PROMPT.md`.

## Update 26 Dec 2026 — Step 14C restore from backup
- Backup page par "Backup se wapas lao": file chuno, items tick karo ya "Sab chuno", confirm. Owner sirf apni library ki file; Super Admin koi bhi (`src/lib/restore.ts`, `RestorePanel.tsx`).
- Sirf missing rows wapas aati hain, existing data kabhi overwrite nahi. Students ki photo wapas nahi aati; bin wale students naye 30 din ke saath bin mein; payments ko naya receipt number; restored libraries bina owner login.
- 32 files / 224 tests, typecheck, lint, build pass. Koi migration nahi. Live login se check baaki.
- Next: owner se poochho (Step 14 poora). Detail `NEXT_PROMPT.md`.

## Update 26 Dec 2026 — migrations live (docs)
- 4 migrations (library_soft_delete, offers_payment_requests, referrals, branch_upi_qr) live Supabase SQL Editor mein chal gaye (Success) + schema reload. Read-only REST probe se columns/tables confirm. Ab koi migration pending nahi.
- Abhi check nahi hua: Super Admin login par Payments/Offers ka "Database update needed" message gaya ya nahi.
- Purana repo `Kingzhumay/librarypro-foundation` (Step 7b) stale hai — push mat karo.
- Next: Step R2 photo setup (`06-r2-photos.md`), phir Step T live testing, phir Step L legal text.

## Update 26 Dec 2026 — UI polish, student details, offer prices, income meter + graphs
- Filter chip rows (Seats SHIFT/STATUS/DUES, Students, Expenses, Super Admin Expenses/Referrals): peeche ki grey line/band hatayi (`lp-chip-scroll` utility, shadow ki jagah halka border).
- Date/time inputs: calendar icon ab hamesha box ke right edge par (`styles.css`).
- Super Admin Analytics: history table ka wrapper `relative` — pehle sr-only span bahar nikal kar page 754px chauda kar deta tha, isse Delete history dialog aur page phone par squeezed dikhte the.
- Smooth UI: button press scale, colour transitions, page fade-in, `overflow-x: clip`, reduced-motion respect.
- Students: naam par tap ya 👁 button → Student details (photo, mobile, exam, pata, joined, status, seat, valid till, paid, due, bookings) + Call / WhatsApp / Edit student (`StudentDetailsDialog.tsx`).
- Libraries → Extend: +1/3/7/15/30/90/180/365 din chips + "kitne bhi din" box + koi bhi date (trial ya paid; Free trial PaymentFields mein). `plan_expiry` date column hai, isliye time-of-day nahi.
- Offers: card aur form dono par har plan ka list price → offer ke baad price + "Save ₹" (`OfferPrices.tsx`). Owner ke Announcements sheet mein running offers prices ke saath + "Is offer se renew karo" → `/app/subscription`.
- Income meter (`IncomeMeter.tsx`, `meter-helpers.ts` + tests): owner Analytics (students × fee, capacity = seats × shifts) aur Super Admin Analytics (paying libraries × plan price). Graphs (`MoneyCharts.tsx`, recharts): income vs expense bars + profit area, Cash/UPI donut, expense category donut, Super Admin income-by-plan-type donut.
- DB "Database update needed" (Super Admin Expenses): migration `20261226200000_platform_expenses_login_passwords.sql` live Supabase par abhi chalana baaki — SQL Editor mein run + `NOTIFY pgrst, 'reload schema';`. Koi naya migration nahi.
- 34 test files / 232 tests, typecheck, lint, build pass. Live login se check baaki.

## Update 27 Dec 2026 — WhatsApp fix, library ke apne messages, Collect fee mein UPI QR
- WhatsApp tap fix: har `wa.me` link ab `src/lib/whatsapp-open.ts` (root mein `installWhatsAppLinks`, capture phase) se khulta hai — phone par seedha `whatsapp://send`, na khule to 1.6s baad `api.whatsapp.com`; computer par naya tab. "Agla reminder" button ka link tap ke waqt badal jaata tha, ab tap ke time ka link hi khulta hai.
- Library ke apne WhatsApp messages: Branch settings → "WhatsApp messages" (Fee reminder, Renewal, Welcome, Rules). Placeholders `{name} {library} {amount} {date} {seat} {upi} {rules} {wifi}`; khaali value wali line skip. Save `branches.seat_colors.messages` (purana unused jsonb column) — **koi migration nahi**. Helpers `src/lib/message-templates.ts`, hook `src/lib/use-messages.ts`, UI `src/components/owner/MessagesSection.tsx`.
- Fees page + Home reminders ab library ka text + UPI ID bhejte hain. Student details mein "Send on WhatsApp": Welcome / Rules / Fee ya Renewal.
- Collect fee mein UPI chuno to library ka apna QR (uploaded QR ya UPI ID se) amount ke saath dikhta hai.
- 36 test files / 237 tests, typecheck, lint, build pass. Live login se check baaki.
- Supabase Management API connect try hua: token galat tha (401). Owner `sbp_` personal access token se dobara connect kare to migrations chat agent chala sakta hai.

**27 Dec (chat agent):** Android shadow fix: page fade-in is opacity only with `backwards` fill (no translateY, no `both`) — the old animation made Chrome on phones draw button glow / card shadows as hard boxes and lines. Super Admin Analytics & Income: new "Active libraries" list (every library with a running plan, its plan, money recorded, last payment); libraries with no UPI/cash entry come first with "Payment not recorded" + "Record payment". Record payment = backfill for the running plan: end date stays the plan's current expiry (never shortened), amount counts in the month the plan started (`created_at` = start date). Helpers `activeLibraryIncome`, `backfillStart` + test. No migration. Checks: 37 files / 241 tests, typecheck, lint, build. **Live login se check baaki.**

## Update 27 Dec 2026 — WhatsApp messages v2
**27 Dec (WhatsApp messages page v2, chat agent):** `/app/messages` ab students-first: **1. Students chuno** (naam / mobile / seat no. search, filter chips, select all, "Hatao (n)"), **2. Type** (built-in + owner ke apne types + "Naya message type"), **3. Message** (tap-to-insert chips: student ke `{name} {mobile} {seat} {start} {date} {days_left} {amount} {fee} {due} {late_days} {late_fee} {total}` + library ke `{library} {upi} {contact} {timing} {address} {rules} {wifi}`; tick kiye student ki details card apne-aap + bhara hua preview, kai students ho to dropdown; "Yeh text hamesha ke liye save karo" / custom ko "Naye type ke roop mein save karo"), **4. Bhejo** (pehle ki tarah ek-ek karke). Branch settings → WhatsApp messages mein naya **Message ki details** (late fee ₹, ek baar / har late din, library contact number, timing) aur **Apne message types** (add / edit / delete, max 20). Sab `branches.seat_colors` jsonb mein (`messages`, `msgSettings`, `msgTypes` keys) — **koi migration nahi**; save hamesha DB se fresh `seat_colors` padh ke karta hai taaki doosri keys na mitein. Late fee default text (late, welcome) mein naye lines; khaali value wali line apne-aap hat jaati hai. Help dialog mein 3 naye items. Files: `src/lib/message-templates.ts`, `bulk-message-helpers.ts`, `bulk-message-queries.ts` (start_date), `use-messages.ts` (`libraryVars`, `useSaveMessageData`), `src/components/owner/MessageTemplateParts.tsx` (chips + type dialog), `MessagesSection.tsx`, `HelpDialog.tsx`, `src/routes/app.messages.tsx`, locales, test `src/test/message-types.test.ts`. Checks: 39 files / 256 tests, typecheck, lint (0 errors, 2 purane warnings), build. **Live login se check baaki.**

## Update 27 Dec 2026 — Referral self sign-up, Pay window, price list, message details, platform theme
- **/join?ref=CODE** (valid code of a live library): owner chooses a password and `joinSignup` (`src/lib/join.functions.ts`, service role on server) makes auth user + organization (`plan_expiry = null`, cheapest active plan for limits, `referred_by` set) + owner profile (`must_change_password = false`) + Main Branch + audit_log; undo on failure; max 5 per referral code per 24h; hidden honeypot field. Owner is signed in; library is **not active** (`org_writable` false) → can look around, PlanBanner says "not active yet — Activate with subscription". Super Admin's verify (`lp_verify_payment_request`) starts the plan from today. Optional WhatsApp to Super Admin with details (no password). Without a valid code the old WhatsApp-only flow stays.
- **Pay subscription window** (`src/components/owner/PayDialog.tsx`, re-exported as `AdminPayDialog`): plan picker (offers + referral ₹ same as Subscription page), QR, UPI link with amount, 12-digit UTR submit (owner only; staff / view-as just see it), "Send payment screenshot on WhatsApp" (library, plan, amount, UTR). PlanBanner now opens this window for everyone.
- **/app/price-list** (Home → "Price list for students"): read-only plans, shifts with 12h timings, UPI QR, rules; Share on WhatsApp, Print.
- **WhatsApp message details** (Branch settings → WhatsApp messages): library name, UPI, address, WiFi, rules overrides (empty = branch values) + up to 10 own details (`{locker_fee}` etc.), live preview per template, warning for `{words}` the app can't fill. Stored in `branches.seat_colors.msgSettings`; no migration.
- **Platform theme**: Super Admin Settings → default light/dark/phone (`platform_settings.default_mode`) + "Make everyone use this theme now" (`theme_reset_at`; each phone forgets own colour/mode once). Public server fn `getPublicTheme` applies it on login/join pages too.
- **Backup/restore**: restored students keep `photo_path`/`thumb_path` (photo shows if the R2 file still exists, else initials). Activity log is not in backups (90 days in DB).
- No migration. Typecheck, lint (0 errors), build, vitest pass. **Live phone check needed.**

## Update 27 Dec 2026 — Super Admin insights, live updates, tones
Libraries page par filter chips: **Sab / 7 din me expire / 15+ din se inactive / Follow-up baaki** (count ke saath). Har card par **Renew WhatsApp** (ya naye library ke liye "Pehla payment WhatsApp") — owner ke number par ready message + `/app/subscription` link, teeno bhashaon mein (`src/lib/library-insights.ts`). Jis library ne kabhi UPI/cash pay kiya uspar **"Paid"** badge. Har library par Super Admin ka chhota **Note** + follow-up date (table `library_notes`, sirf Super Admin RLS). Inactive = chalu plan, aur 15 din se na naya student na fee entry (RPC `lp_library_activity()`, Super Admin only). Analytics: **Trial → Paid** card (trial jo paid bane, 30 din ke naye sign-up jinhone pay kiya) existing plan_history se, aur **Download CSV** (poori income history, file phone par banti hai, Excel-safe). **Live updates** (`src/lib/live-sync.ts`): data phone mein cache rehta hai, Supabase Realtime se jis table mein badlav aaye sirf wahi screens refresh; app par 30 s baad wapas aane par screen refresh; realtime na mile to khuli screen har 2 min refresh. Isse owner ka lock verify hote hi turant khulta hai (pehle 5 min tak purana dikhta tha). **Tones** (`src/lib/sounds.ts`, Web Audio, koi file nahi): payment = "ka-ching", Super Admin accept = 3 rising notes, referral se nayi library = sparkle; avatar menu mein **Sound On/Off**. Offers cards (Super Admin + owner feed) par festival ke hisaab se **doodles** (toran, diya, rang, fireworks, tree, chaand, patang …) naam ya date se (`src/lib/festival.ts`, `FestivalDoodle.tsx`). Purana stale test `foundation_rules.test.sql` (public settings count) theek kiya. **NEW migration `supabase/migrations/20261227120000_library_notes_activity_live.sql`** (idempotent; notes table, activity RPC + indexes, realtime publication) — owner SQL Editor mein chalaye + `NOTIFY pgrst, 'reload schema';`. Tab tak Note/Inactive chips chhupe rehte hain aur live updates ki jagah 2-min refresh. Test `supabase/tests/library_notes_activity.test.sql`. Checks: 44 files / 284 tests, typecheck, lint, build, sab SQL tests local Postgres par. **Live login / phone par check baaki.**


## Update 27 Dec 2026 — Feature updates (What's new) + money colours
- **What's new updates:** naye owner-visible features `src/lib/release-notes.ts` ke `RELEASES` mein likhe jaate hain (har future change par ek entry, newest first, unique id). Kuch apne aap nahi jaata: Super Admin → Announce par "Updates waiting for approval" dikhta hai → Review → text/emoji/highlights edit, plans chuno (khali = sab plans, baad mein bane plans bhi), audience/pin/expiry → **Approve & publish**, ya Save draft, ya Skip. Published update baad mein Edit/Delete ho sakta hai; skipped list se "Bring back". Owner ki bell feed mein updates alag "What's new" group mein colourful card (New = green, Improved = blue, Fixed = amber) ke roop mein, notices/offers ke neeche, taaki mix na ho.
- Normal announcement ko bhi ab plans ke hisaab se bheja ja sakta hai.
- Migration `supabase/migrations/20261227160000_feature_updates_plan_target.sql` (columns kind/status/plan_ids/highlights/release_id, unique release_id, naya owner read policy: sirf published + plan match). Test `supabase/tests/feature_updates.test.sql` local Postgres par **FEATURE UPDATE TESTS PASSED**, do baar chalane par bhi safe. Jab tak migration nahi chalti: purane notices normal chalte hain, Announce page par amber "Database update needed" card aata hai, update/plan buttons band rehte hain.
- **Money colours:** `src/lib/money-tone.ts` — income green, kharcha red, profit ≥ 0 green / loss red, active subs blue, trials amber. Super Admin Income cards, profit box, owner + Super Admin Expenses (amounts −₹ red, breakdown bars red), Income vs Spent chart (green/red bars, profit line zero ke neeche red).
- Typecheck, lint (0 errors), vitest 46 files / 300 tests, production build pass. **Live phone par click-through baaki.**

## Update 27 Dec 2026 (18:00) — atomic Record Subscription, restore receipts, legal text, banner designs
- Migration `20261227180000_record_subscription_receipts.sql` (run after 12:00, 14:00, 16:00; safe twice):
  - `lp_record_subscription(...)` RPC: Income row + library expiry/plan in ONE transaction (Super Admin only). App falls back to two saves with undo if the RPC is missing.
  - Invoice trigger keeps a valid, unused `LIB<n>-<digits>` number (restore keeps old receipts); counter moves past it; duplicates/junk get the next free number.
  - `announcements.banner` check now allows short specs `t=..;c=..;s=..;k=..`.
- Restore no longer drops `invoice_no`; "renumbered" count = rows the DB actually changed.
- Privacy s6 + new Terms s6 "Recycle bin, backup and restore": 30-day student auto-delete (reminders 10/5/2 days), 30-day library restore window then admin may delete, backup/restore. Policy date 27 Dec.
- Banners: 15 new customisable designs (`BannerTemplates.tsx`; colours, 14 stickers, top word) + 6 old ones; 15 ready messages (`ready-announcements.ts`, text in locales `bnr.ready.m`). All SVG/CSS + system fonts: no images, no Storage, no extra requests.
- Tests: `supabase/tests/record_subscription_receipts.test.sql`, `src/test/banner-templates.test.tsx`.
- Still pending: R2 setup (owner, Cloudflare dashboard), live phone testing (Step T).
