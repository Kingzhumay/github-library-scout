# LibraryPro — Full spec: vision, rules and step details (v5, 29 Dec 2026)

You are working on **LibraryPro** (GitHub repo `Kingzhumay/github-library-scout`, branch `main`). Stack: TanStack Start on a Cloudflare Worker (`librarypro-foundation`), the owner's own free Supabase project (database + auth), Cloudflare R2 for photos. PWA already exists (`public/manifest.webmanifest`, `src/lib/register-sw.ts`).

**Read first, before any change:** `AGENTS.md`, `NEXT_PROMPT.md`, `handoff/04-decisions.md`, `handoff/06-r2-photos.md`, `handoff/07-usage-meters.md`, `src/lib/usage-meters.ts`, `src/lib/estimate-calculator.ts`, `src/components/admin/UsageCard.tsx`, `src/components/admin/EstimateCalculatorDialog.tsx`, `src/lib/library-insights.ts`, `src/lib/live-sync.ts`, `src/lib/offline-fees.ts`, `src/server.ts`, `wrangler.jsonc`.

**How to work:** follow `plan/README.md` (work loop, size of each message, GitHub save rules) and tick progress in `plan/PROGRESS.md`. This file is the **what**; those two files are the **how** and **where we are**.

- Never enable Lovable Cloud. Database = the owner's own Supabase. Photos and archives = Cloudflare R2. Secrets only in Cloudflare Worker secrets, never in the repo, the browser or chat.
- **Database changes:** write a **new** idempotent file in `supabase/migrations/` (never edit an old one), add a SQL test in `supabase/tests/`, and tell the owner to run it in the Supabase SQL Editor followed by `NOTIFY pgrst, 'reload schema';`. The Supabase GitHub integration may also auto-apply it, so only push a tested file. Until it runs, the app must show "Database update needed" instead of breaking. Prefer no migration when an existing table can hold the data.
- All new text in all three locale files (`en`, `hi`, `hinglish`) via `react-i18next`. All dates and times in Asia/Kolkata (IST).
- Follow the existing design (see `handoff/04-decisions.md`). Phone-first, tap targets ≥ 44 px, dark mode.
- Add tests for every rule (`bunx vitest run`), keep `bunx tsc --noEmit` and `bun run build` passing.
- Don't invent extra features. If something here is unclear, ask the owner before building it.

---

## The main goal: almost zero load on Supabase

Target network: **75 libraries × ~85 students (~6,400 students) + 75 owners + 75 staff**, at **peak** activity, inside the **free plans**:

| Meter | Free limit | Target at the network above |
| --- | --- | --- |
| Supabase egress / month | 5 GB | ≤ 3 GB (owner is fine with 2–3 GB; never pay) |
| Supabase database size (after 12 months) | 500 MB | ≤ 300 MB |
| Supabase monthly active users | 50,000 | ~6,500 |
| Cloudflare Worker requests / day | 100,000 | ≤ 60,000 |
| Cloudflare Worker CPU per request | 10 ms | ≤ 5 ms measured |
| Cloudflare Worker outside calls per request | 50 | ≤ 40 |

The owner app makes the most requests, so load-saving matters most there. Every step must explain its expected load at this network size and update the Estimate System Calculator assumptions when it adds load.

**Load rules.** Select only needed columns, never `select *`, 30-row pagination, counts with `head: true`, pull-to-refresh, small write responses (`return=minimal` where possible).
Be aware the code does **not** fully follow these yet: `src/lib/live-sync.ts` uses Supabase Realtime and a 2-minute refresh fallback, and many queries use `staleTime` of 0, 30 s or 1 min. Step 6 fixes this. Until Step 6, don't add any new Realtime, polling or short staleTime.

**Free Worker limits apply to every Worker task:** max 10 ms CPU and max 50 outside calls (fetch to Supabase, R2, push services) per request or cron run. Any job with many items (pushes, archives) must be split into small chunks, each handled in its own request. Measure CPU on one real library before rolling out.

---

## Decisions that change older rules (owner approved, 29 Dec 2026)

1. **Students now get a login.** This replaces "Students no login" in `handoff/04-decisions.md`. Update that file.
2. **Read-only cache on the phone is allowed** to save load. This replaces "No browser/device storage for persisted business records", with conditions:
   - The server stays the only source of truth.
   - The cache is never used to write.
   - It is cleared on logout.
   - It is checked with a cheap "anything changed?" version call (Step 6).
   - If anything looks wrong, the app falls back to a full reload.
   - **One exception stays:** the offline fee outbox in `src/lib/offline-fees.ts` (fee entered with no internet, sent automatically when online, each entry has its own payment id so it is never saved twice). Keep it, clear it on logout only after it has been sent, and show the owner unsent entries clearly. Check-ins are never saved offline.
3. **Check-in history older than 5 days moves to Cloudflare R2.** Supabase keeps only the last 5 days and today's live status.
4. **Supabase Realtime is removed in Step 6** and replaced by the version check (Realtime has a 200-connection limit on the free plan and doesn't fit 6,500 users).

---

## Step order

### Step 1 — Estimate System Calculator upgrade (zero load, browser only)
In the existing calculator (`EstimateCalculatorDialog.tsx`, `estimate-calculator.ts`):
- **Assumptions summary:** a compact box under "Maximum capacity" and "Time until full", listing: students per library, daily active %, activity mode, history months, photo %, growth %, average response size, DB per student/month.
- **Min–max per mode table:** rows Light (normal) / Medium / Peak. Columns:
  - min–max libraries on the free plan
  - min–max students
  - **Supabase: egress per month and DB size** (Supabase free has no request limit, so don't show "Supabase requests per day")
  - **Cloudflare: Worker requests per day**
  - which limit is hit first

  Base "min" and "max" on a lower and a higher daily active % around the current input. Show the range used in the assumptions box.
- **Paid plans in the table:** show the paid plan name and its **official monthly price**. Check the current price on the official Supabase and Cloudflare pricing pages, store it as an editable constant with a "price checked on" date. Today the owner pays **₹0**.
- Pure functions + tests. No new network calls.

### Step 2 — Usage alerts 70% / 90% (Super Admin)
- Banner at the top of the Super Admin dashboard when any free-plan meter crosses 70% (amber) or 90% (red). Use the meter data that is already loaded. **No extra calls.**
- No push here. The daily push to the Super Admin is added in Step 7, after push exists.

### Step 3 — Plans comparison, earnings, profit and break-even (Super Admin → Plans, zero load)
- **Comparison table:** all plans side by side, with price, duration, features, limits and how many libraries are on each plan now.
- **Edit preview:** while editing a plan's price, show old vs new price, and earnings per month and per year for X libraries. X defaults to today's count and can be edited.
- **Real profit:** earnings minus monthly Supabase + Cloudflare cost. Today the cost is ₹0. Also show the paid-plan cost from Step 1 (with an editable USD→INR rate), and at how many libraries a paid plan would be needed (from the calculator).
- **Break-even:** how many libraries cover the server cost.
- All math in the browser from data already loaded.

### Step 4 — Renewal reminder days set by Super Admin
- What it is for: today a library shows in "Overdue / ending soon" and "Expected renewals" 7 days before its plan ends (`EXPIRING_DAYS = 7` in `src/lib/library-insights.ts`). The Super Admin should be able to choose 3, 7 or any number of days.
- Save it in the existing `platform_settings` table (key `expiring_days`, Super Admin only), so **no migration**. Default 7 if the row is missing. Read it once with the other settings (no extra call per screen).

### Step 5 — Growth dashboard (Super Admin → Income)
- Monthly graph of new libraries, libraries that left, and earnings.
- Build the monthly summary once and keep it saved. Rebuild only the current month; past months never change. Don't recalculate on every open.

### Step 6 — Load saving (whole app, owner app first)
Example: today an owner opens Students ~20 times a day, each time the full list (~40 KB) comes from Supabase. After this step the list stays on the phone, and only a ~0.5 KB "anything changed?" call comes down, plus the changed list only when something changed.
- **Version counters:** a small table `library_versions (org_id, table_name, version)` and triggers on the business tables (students, bookings, payments, seats, shifts, fee_plans, expenses, waitlist, and later attendance) that add 1 to the version of that library + table on every insert, update or delete.
  - The app stores the list plus its version on the phone.
  - On opening a screen it calls one RPC that returns all versions for the library (~0.5 KB, **directly to Supabase, not through the Worker**).
  - Same version → show the phone copy, no download. Higher version → reload only that list.
  - Unknown/missing/odd values → full reload.
- **Replace `live-sync.ts`:** remove Supabase Realtime and the 2-minute fallback. Instead: version check when a screen opens, when the app comes back after 2+ minutes, and on pull-to-refresh. Keep the "lock opens right after Super Admin verifies" behaviour using the version check on app return. Remove the realtime publication in a new migration.
- **Owner's "Today's attendance" screen (Step 10):** updates when the screen opens, when the owner taps **Refresh** (or pulls down), and automatically **every 2 hours** while the app is open. Show "Last updated 4:05 PM" at the top. Nothing runs when the app is closed.
- **staleTime** (how long a loaded list counts as fresh, so reopening a screen within that time makes no server call): set every query to 5 minutes. Exceptions must be listed in `NEXT_PROMPT.md` with the reason. **Refresh button / pull-to-refresh always loads new data at once**, ignoring the 5 minutes, on every list screen.
- Show "Offline, last updated 4:05 PM" when offline. Buttons never freeze: on a save failure, show a clear error and a retry.
- Smaller responses: only the columns each screen needs.
- Photos: already compressed in R2 (see `handoff/06-r2-photos.md`). Keep it that way for every new photo, including booking-request photos.
- Reports and analytics: build them once a day and serve them from Cloudflare cache. Don't rebuild on every open.
- Screens that are not open never fetch data.
- Measure before and after, write the numbers in `NEXT_PROMPT.md`.

### Step 7 — Push and cron foundation (new)
- **Web push:** VAPID keys as Worker secrets, a `push_subscriptions` table (user, device, endpoint, keys), a "Turn on notifications" button, and a test push. Explain on screen that on iPhone push works only in the installed app (iOS 16.4+).
- **Cron:** add a `scheduled` handler to `src/server.ts` and a `triggers.crons` entry in `wrangler.jsonc`.
- **Chunking:** a cron run never sends many pushes itself. It splits the work into chunks of max ~10 pushes and calls the Worker's own protected endpoint once per chunk (secret header), so each request stays under 10 ms CPU and 50 outside calls. Measure CPU per push and adjust the chunk size.
- **Rate-limit counters:** use Cloudflare's Workers Rate Limiting binding or a Durable Object (check what the free plan allows today and explain). Don't use KV for counters (1,000 writes/day free) and don't write a Supabase row for each try.
- Add the Super Admin daily push for usage alerts (from Step 2) here.
- **Every push is also saved as an announcement**, so people who didn't get the push still see it in the app's announcements feed:
  - Super Admin → owners: the existing announcements (keep as is).
  - Owner → their own students (new): the owner writes a library announcement; only that library's students can read it (RLS). Students load it with the version check (Step 6), no polling.
  - Automatic messages (holiday, reminders that matter) are saved the same way.
- **Egress tip (free, no paid plan):** in Supabase Auth settings, raise the login token (JWT) expiry from 1 hour to 24 hours. Logins then refresh about once a day instead of on most app opens (~half the auth egress). This is safe because of the "instant logout" rule in Step 8 (old logins stop working for check-in the moment the owner resets them). Explain it to the owner before changing it.

### Step 8 — Student login and safety
- A student login is created **only when the owner approves** the student's first booking (Step 9). Before approval the person is an unverified request, not a student, and has no login.
- **Login = phone + 6-digit PIN, always through the Worker** (server function), never directly from the browser to Supabase.
  - Auth email: `s-<student_id>@students.librarypro.app` (one login per student record), never `<mobile>@librarypro.app`, so a student's number can't clash with an owner or staff login, and the same phone can belong to two students (siblings) or to two libraries.
  - On login the Worker looks up the phone. If it matches more than one student, show a choice (library + name).
  - Supabase password = HMAC(Worker secret `STUDENT_PIN_PEPPER`, student_id + PIN). The real password is never known to the browser, so nobody can guess PINs directly against Supabase. Supabase does the slow hashing; the Worker only does a fast HMAC (fits the 10 ms CPU limit).
  - Make sure students can't sign up or sign in on their own outside this flow.
- **What students can do** (nothing else): see the seat map, book a seat, pay, renew their plan, check in and check out, see **their own** attendance record at any time, apply for leave, send an "I was present" request.
- **RLS:** add a `student` role. A student reads and writes only their own records. The public seat map shows only free/occupied seats, never names.
- **One student, one phone (family phone allowed):**
  - On first login the phone gets a random device key, kept in IndexedDB with `navigator.storage.persist()` requested. The Worker saves only its hash.
  - **One phone can be bound to up to 2 students** (brothers/sisters sharing a phone; owner can change this to 1–3 per library). Each student has their own PIN. On that phone, the check-in screen asks "Who is checking in?" and needs that student's PIN. The owner sees a "shared phone" label on both students, and the live photo at check-in shows who came.
  - If the key is lost (browser data cleared, new phone), the student can move to the new phone **themselves once every 30 days** with their PIN; the old phone is logged out. A second move inside 30 days needs owner approval.
  - The owner sees "Phone changed on <date>" on the student card and has a one-tap "Reset phone".
- **Instant logout on reset:** each student row has a `session_version`. When the owner resets the PIN or the phone, or the student moves to a new phone, it goes up by 1 and the Worker also signs out the student's other sessions. Every Worker action (check-in, check-out, booking, leave, "I was present") checks this number, so an old login stops working **at once**, even if its token has not expired yet.
- **No login notifications to the owner** (owner decided: too many alerts). Instead:
  - **PIN lock:** works like a phone lock and gets longer each time. 5 wrong PINs → **5-minute** lock. After that, each further wrong PIN adds a longer lock: 6th → 15 minutes, 7th → 30 minutes, 8th and later → 1 hour each. The student sees a **countdown timer** ("Try again in 4:59"). A correct PIN resets the count to 0. The owner is not notified, but an owner PIN reset also clears the lock.
  - **Shared phone:** entries made from a phone bound to more than one student get a **"Shared phone" tag** on the owner's attendance sheet. No notification.
  - New phone / phone move: no notification; only the small "Phone changed on <date>" note on the student card.
- **PIN at every check-in / check-out:** the login stays saved so the student doesn't log in daily, but each check-in and check-out asks for the 6-digit PIN again. So if someone picks up a student's unlocked phone, they still can't check in for them. The login pass (token) itself is never shown anywhere. The Worker checks the PIN against `students.pin_check` = HMAC(Worker secret `STUDENT_PIN_CHECK_KEY`, student_id + PIN), inside the same check-in request (no extra call). Wrong PINs here count toward the same 5-try lock. The owner can turn "PIN at every check-in" off per library in library settings (default on, confirmed by the owner).
- **PIN safety:** Lock steps as above (5 wrong → 5 min, then 15 min, 30 min, 1 hour), counted on the Worker with the lock end time saved server-side, so closing the app or clearing the browser does not skip the timer. The PIN is never stored in plain text and never shown to the owner. The owner can only reset it, then share the new PIN with one WhatsApp tap.
- **Spam limits**, checked on the Worker before Supabase is touched:
  - at most 1 pending booking request per phone
  - at most ~20 new booking requests per library per day (the owner can change this)
  - per-IP and per-phone rate limits
- **Fake attempts:** keep only a daily **count** per student/library (one row per student per day, updated), never a row per attempt.

### Step 9 — Seat map, booking, payment, approve/reject
1. Anyone who scans the library's entrance QR sees the free-seat map, **no login needed**. Cloudflare caches it for about 1 minute, so Supabase is hit at most once per minute per library.
2. The student picks a seat, shift and plan, enters name and phone, uploads a photo (compressed, stored in R2), pays by UPI to the owner's UPI QR (already in the app), and enters the UTR (screenshot optional, R2). The request is **pending**.
3. **Booking requests are saved only through the Worker** (service role, after the spam limits). RLS must not allow any insert without login.
4. **Seats are booked per shift.** One seat can have different students in different shifts (e.g. morning + evening, or 1st half + 2nd half). Full day uses all shifts. A seat counts as taken only for the shifts that overlap (use the existing shift bits / `slot_mask`). The public seat map shows free/occupied **per shift**.
5. **A pending request does not hold the seat.** Others can still request it. When the owner approves, availability is checked again inside one database transaction. If the seat is taken **for an overlapping shift**, the approval stops with "This seat is no longer free in this shift, choose another seat for this student" (the owner can pick another seat and approve). Other pending requests for the same seat stay pending; the owner rejects them or moves them to another seat. The owner sees "2 requests" on that seat.
6. The owner gets an in-app badge (plus a push if turned on in Step 7) and chooses **Approve** or **Reject** (with a reason).
7. **Approve** creates or updates the student, marks them verified, assigns the seat, records the payment in fees, includes it in analytics, and creates the login. The owner gets a one-tap WhatsApp button to send the login.
8. **Reject** tells the student why, and **deletes the request's photo and payment screenshot from R2 right away**. Pending requests not decided in 7 days are rejected automatically with the same cleanup.
9. **Renewal** by an existing student uses the same pending → approve/reject flow.

### Step 10 — QR check-in / check-out
- **One QR per library at the entrance**, used for both booking and check-in. After login, the scan shows:
  - **Check in / Check out** if the student has a seat and an active fee
  - **Book a seat** if they have no seat
  - "fee expired" if the fee has expired: no check-in, and the owner sees an alert
- **Two check-in options. The owner picks one per library, or both:**
  - **A. Printed QR + location.**
    - Location: allowed area is **150 m by default**; the owner can change it in library settings (50–500 m). The phone's reported accuracy must be within the allowed area, and the distance to the library's saved location minus the accuracy must be within it. If accuracy is worse, show "Location weak, go near a window and try again".
    - Library Wi-Fi (optional): the owner taps "This is our library Wi-Fi" while connected; the Worker saves that public IP. **Up to 4 saved Wi-Fi IPs** (e.g. two routers or two internet connections; IPv4 and IPv6 both). The owner can re-save or delete them when the internet provider changes.
    - The owner can print a new QR any time, and the old one stops working at once.
  - **B. Changing QR** on an owner phone or tablet. It changes every 30 seconds, is made on the device from a secret, and needs no internet call. The Worker accepts the current and the previous code (clock drift). Optional.
- **Check-in rules, set by the owner per library:**
  - **Always on (owner can't turn off):** right library QR (printed or changing), student logged in, active fee, their own seat, time inside their window.
  - **Extra checks the owner can switch on or off:** Location, Library Wi-Fi, Bound phone, Changing QR.
  - The owner also picks **how many of the switched-on extra checks must pass**: all of them, or at least 2, or at least 1. Default: Location + Bound phone switched on, both must pass.
  - Every rule is checked the same way on Wi-Fi and on mobile data. Example: if the owner made Wi-Fi compulsory, a student on mobile data fails. If the owner chose "at least 1 of Location / Wi-Fi", mobile data passes only with a good location.
  - The owner's list shows which checks passed for each entry (e.g. "Location ✓ · Wi-Fi —"), so nothing is hidden.
- **Time windows** (always the Worker's IST time, never the phone's clock):
  - The window is **per student**, based on that student's own booked shifts.
  - Check-in: from 30 minutes before the shift starts until the shift ends.
  - Check-out: any time after check-in, until 2 hours after the shift ends. After that the check-out stays empty.
  - Night shift: the owner enters shift times with AM/PM as today (e.g. 10:00 PM – 6:00 AM). When the end time is earlier than the start time, the app understands the shift ends the next morning by itself. The entry belongs to the date the shift starts. Students never type times.
  - Student with several shifts or full day: one window from 30 min before their earliest shift to the end of their latest shift. Up to 3 in/out pairs per day (break allowed).
- If any check fails, nothing is saved and the daily fake-attempt count goes up.
- If the network is down, don't save the scan offline. Show "No internet, try again". Each scan has a unique ID, so a retry never creates a double entry. One check-in per student per 2 minutes.
- The owner's and staff's "Today's attendance" screen shows the student's photo next to each check-in, so someone using another person's login is caught. It updates while open as described in Step 6.
- Be honest in the UI and docs: no method is 100% bypass-proof (fake GPS apps exist). The layers above make faking very hard.
- **Load:** all checks run on the Worker. Only a valid check-in or check-out writes one tiny row to Supabase.

### Step 11 — Reminders, absent, leave, holidays, corrections, archive
- **Timing follows each student's own shift.** A Cloudflare cron every 15 minutes finds shifts that just started or ended, per library, and sends the work in small chunks (Step 7).
- **Reminder:** 30 minutes after shift start, if the student hasn't checked in, send a push (may arrive up to 15 minutes later). Free web push only, no paid WhatsApp API.
- **Absent:** at shift end, no check-in and no leave or holiday means **Absent**.
- **Owner can mark Present by hand.**
- **Forgot to check out:** leave the check-out **empty**. No auto check-out, and no repeated alerts.
- **"I was present" request:** the student sends it; the owner can approve within 30 days. Pending requests are small rows in Supabase. On decision:
  - Date still in Supabase (last 5 days): update that row and delete the request.
  - Older date: save the result as a small "correction" row. **Only the archive job writes R2 files**; it applies corrections on its next run and then deletes them. One writer means no lost entries. The owner and the student see the corrected entry **immediately** (the record merges the correction on top of the archive), so the owner never waits or sees an old value.
- **Leave:** the student applies in advance, within a monthly limit the owner sets, or the owner adds it.
- **Library holiday:** the owner marks a date, nobody is absent that day, a push goes to every student of that library (in chunks), and it is saved as a library announcement (Step 7) so every student sees it in the app. The owner also gets a one-tap WhatsApp share of a ready message for the library's group.
- **No alert for long absence.**
- **Attendance record:**
  - A student sees **only their own** record, at any time.
  - The owner sees everyone's record.
  - Attendance % appears in the student record and the monthly report.
  - Absence doesn't change fees.
- **Archive every 5 days:** move check-in/out history older than 5 days from Supabase to R2, as **one compact file per library per month** (one line per entry: date, student, seat, shift, check-in, check-out or empty, status present/absent/leave/holiday, source QR/owner/correction). Process one library per request.
- **Viewing old records:** through the Worker from R2. For a student the Worker returns only that student's lines and caches the result. Owner and student can filter by month or student and download. If reading a month file takes over 5 ms CPU, split files per student instead and report it. Student profile, seat, fees, payments and notes **always stay in Supabase and stay fully editable**. Only the scan history moves.
- **Archive and the rest of the app:**
  - Backup (14A) includes the library's archive files, or clearly says "attendance archive not included" with a separate download.
  - Restore (14C) puts them back.
  - "Delete library forever" deletes its archive files.
  - The 30-day student purge removes that student's lines from the archive files.

---

## Done means (for every step)
- The feature works on phone and desktop in all three languages.
- Tests for the rules pass, typecheck passes, build passes.
- The expected Supabase and Cloudflare load at **75 libraries × 85 students, peak** is written in `NEXT_PROMPT.md`, with measured Worker CPU for new Worker code, and the Estimate System Calculator is updated if the step adds load.
- `plan/PROGRESS.md` is updated in the same message (see `plan/README.md`).
- Stop and report to the owner in simple Hinglish: what was built, where to find it, what is left. Then wait.
