# LibraryPro — PROGRESS (update in the same message as the work)

Rules: see `plan/README.md`. One mini-step per message. Tick ✅, move the pointer, save. Credits are **rough estimates** (Lovable charges by work done); write the real number in the table if the owner tells you (More options → Credits used).

## Current mini-step
**6.4** — Replace `src/lib/live-sync.ts`: remove Supabase Realtime + 2-minute fallback (new migration removes the realtime publication). Instead: version check when a screen opens, when the app comes back after 2+ minutes, and on pull-to-refresh. Keep "lock opens right after Super Admin verifies" via the version check on app return. Spec: `plan/SPEC-v5.md` → Step 6. Lists already go through `versioned()` (`src/lib/versioned-query.ts`, 6.3), so invalidating a list = 1 tiny version call + download only if changed.

## ▶ Yahan se shuru karo (last update: 30 Dec 2026, 15:55 IST)
- **Agla kaam:** mini-step **6.4** (upar "Current mini-step" dekho). Pehle `plan/README.md`, phir ye file, phir `plan/SPEC-v5.md` → Step 6.
- **Code kahan hai:** GitHub `main`, last code commit = Step 6.3 (30 Dec 2026, ~15:55 IST).
- **Checks at Step 6.3:** 66 test files / 425 tests pass (`npx vitest run --maxWorkers=3`), typecheck, build, lint on changed files 0. (SQL tests unchanged since 6.1 — no migration in 6.2 / 6.3.)
- **Aage ka order (ek message = ek mini-step):**

| # | Mini-step | Andaza credits |
|---|---|---|
| 1 | 6.4 → 6.7 Load saving (6.4 = 2–3, nayi migration) | 8–12 |
| 2 | 7.x → 11.x Push/cron, student login, booking, QR, attendance | upar ki table dekho |

## Known limits (jaan-boojh kar, by design)
- **2.1 Usage alert banner:** dashboard par koi naya server call nahi karta. Sirf pehle se load hua data (React Query cache `platform-usage` + `platform-usage-meters`) padhta hai. Isliye banner **tabhi dikhega jab is session mein Settings → Free plan usage ek baar khul chuka ho.** Roz apne-aap alert ke liye Step 7.5 (daily usage-alert push) hai.
- **3.1 Plans comparison table:** har plan ki libraries ginne ke liye Income wali purani cached list (`useSubscriptionOptions`, key `["income","options"]`, 5 min) use karti hai. Agar wo list pehle se load nahi hai, to Plans page par **ek chhota read hota hai (~75 rows)**. Naya call type nahi.
- **3.2 Earnings preview:** sirf browser maths, koi call nahi. "X libraries" default = us plan par abhi ki libraries (3.1 wala count); New plan mein purana price nahi dikhta.
- **3.3 / 3.3b Quick comparison calculator (Plans):** profit ab alag card nahi, Plans par **New plan ke bagal ka button** hai jo poora Estimate calculator + "Library kamai aur asli profit" ek popup mein kholta hai. "Aaj" ke live numbers sirf tab aate hain jab is session mein Settings → Free plan usage khula ho (cache `platform-usage`, Plans se fetch nahi); warna saved / default values. Kamai = (aaj ki kamai ÷ paying libraries) × calculator libraries. Kharcha = har zaroori paid plan ka base price jod kar (Supabase Pro $25 + Workers Paid $5), extra usage nahi; R2 pay-as-you-go ka kharcha shamil nahi. USD→INR default ₹93.6 (29 Dec 2026), badal sakte ho, isi phone par yaad rehta hai.
- **5.1 Saved monthly summary:** `platform_settings` key `growth_summary` (JSON, Super Admin only, **no migration**). **"Left" ka matlab:** library jiska plan us mahine khatam hua aur aaj tak renew nahi hua, ya jo us mahine recycle bin mein gayi (dono mein jo pehle ho, ek library ek hi baar). **New** = us mahine bani library (recycle bin wali bhi). **Earnings** = UPI + cash entries, `created_at` ke IST mahine se (Income cards wala hi rule). Past months **freeze** ho jaate hain: mahina khatam hone ke baad ek aakhri baar bante hain, phir kabhi nahi. Isliye purani entry baad mein edit/delete ho, ya purane mahine mein band hui library baad mein renew ho, to purana mahina **nahi badlega** (spec rule). Current month din mein max ek baar banta hai (ya Refresh par), to aaj ki nayi entry graph mein Refresh dabane tak / kal tak nahi dikhegi. Saved value kharab / purani version ho to poora dobara banta hai.
- **5.2 Growth graph:** Super Admin → Income par card, sirf 5.1 ka saved summary dikhata hai. Default 12 mahine (6 / 12 / All). Totals (nayi, chali gayi, net, kamai) sirf dikhaye gaye mahino ke. Chali gayi library ki purani kamai **uske mahino mein rehti hai** (kuch delete nahi hota). Refresh sirf is mahine ko dobara banata hai; purane mahine nahi badalte.
- **6.1 Version counters:** ek SQL statement = +1 per library per list (row ke hisaab se nahi), to 20 seats ek saath add = +1. `refunds` → "payments" version. Freeze bookings ki end date badalta hai, isliye "bookings" bump hota hai. `branches` / `organizations` (library naam, seats count, plan) track **nahi** — wo Step 6.2/6.3 mein pehle jaise load honge. Attendance Step 10 mein judega. Migration chalne se pehle ke badlav gine nahi jaate (sab 0 se shuru) — koi dikkat nahi, kyunki phone par pehli baar poori list aayegi.

- **6.2 Phone copy (Students):** sirf bina search wale pages phone par rehte hain (har library + list max 20 pages, purana pehle hatta hai). Search hamesha server se. Phone copy tabhi dikhti hai jab version **bilkul same** ho; badla / ajeeb / call fail = poori list dobara (purana tareeka). `useStudentMoney` (paid / due chips, bookings + payments) abhi pehle jaisa load hota hai → 6.3. Realtime (`live-sync.ts`) abhi bhi chalta hai aur list invalidate karta hai → har aise refresh par +1 chhota version call (~0.3 KB); 6.4 mein Realtime hatega. Logout (button ya session khatam) par saari phone copies mit jaati hain; offline fee outbox nahi chhua. 6.1 SQL na chala ho to Students par "Database update needed" note aata hai aur list pehle jaisi har baar poori aati hai.

- **6.3 Phone copy (baaki lists):** har list batati hai wo kaun kaun si lists padhti hai; phone copy tabhi chalti hai jab **sab** ka version same ho (e.g. Fees dues = bookings + payments + students + seats). Jo list aaj ki date par depend karti hai (dues, days left, aaj ki fees, running bookings, analytics) uski copy mein **aaj ki date** judi hai → naya din = nayi download. Search wale pages save nahi hote. "Table abhi nahi bani" (fee plans / refunds migration pending) wala jawab save nahi hota. **Abhi nahi jude (by design):** student picker (20 rows, search + apna offline list pehle se), ek student / ek booking ke dues popup (`useStudentBalances`, booking dialog — chhote, branch nahi pata), purge reminder (time se badalta hai, sirf data se nahi), `branches` / `organizations` / plans / offers / announcements / staff / payment requests (6.1 track nahi karta). Library ka pata branch list load hone par chalta hai; Super Admin "view as" mein version call allowed hai.

## Owner ideas (spec mein abhi nahi — owner "haan" bole tab plan mein daalo)
- **29 Dec 2026 — Library Freeze section** (owner ne 29 Dec ko neeche add karne ko kaha → **Step 12** dekho, file ke end mein): jo library ~3 mahine se pay nahi kar rahi, wo "Frozen" section mein jaaye. Uska poora data (library + students + bookings + payments …) backup ho kar **Cloudflare R2** par save ho, aur Supabase se hata diya jaaye (Supabase par load na pade). Library wapis pay kare to **Unfreeze** = R2 se data wapis Supabase mein, phir students add/edit/remove sab normal. Super Admin ke liye ek button se poori library ka backup / restore / import bhi. Pehle se hai: Step 14A backup (JSON download), 14C restore (sirf missing rows), recycle bin. Ye naya kaam hai (R2 write, chunked Worker jobs — 10 ms CPU / 50 calls limit, unfreeze par restore, growth summary mein frozen ko "left" maana jaaye ya nahi). Andaza **6–10 credits**, 4–5 mini-steps (Step 6 ke baad, Step 11 archive ke saath fit hota hai). Growth graph par asar nahi: purani kamai purane mahino mein waise hi rahegi.

- **30 Dec 2026 — Library naam + unique library code** (owner ne 30 Dec ko add karne ko kaha → **Step 13** dekho, file ke end mein): owner khud apni library ka naam badal sake (jo invoice, receipt, price list, header sab jagah dikhe), aur har library ka ek unique serial code ho jisse Super Admin library search kar sake aur uska data nikaal sake.

## Session log (date + time, IST)
| Date | Time | Commit | Kya hua |
|---|---|---|---|
| 29 Dec 2026 | 17:49 | `eb6d8f9` | `plan/` folder bana (rules, progress, spec v5) |
| 29 Dec 2026 | 17:55 | `4871f5f` | 1.1 Assumptions box |
| 29 Dec 2026 | 17:58 | `455dd5f` | 1.2 Min–max logic |
| 29 Dec 2026 | 19:37 | `bb3f88c` | 1.3 Min–max table UI |
| 29 Dec 2026 | 19:53 | `1b7f908` | 1.4 Paid plan naam + price |
| 29 Dec 2026 | 20:05 | `a25bba1` | 2.1 Usage alert banner 70% / 90% |
| 29 Dec 2026 | 20:13 | `988af85` | 3.1 Plans comparison table |
| 29 Dec 2026 | 20:26 | `c266140` | 3.2 Edit plan earnings preview |
| 29 Dec 2026 | 21:00 | `071f13f` | Ye "Yahan se shuru karo", known limits aur session log likha |
| 29 Dec 2026 | 21:15 | `49ba085` | 3.3 Real profit + paid-plan cost (USD→INR) + break-even |
| 29 Dec 2026 | 21:29 | `923b2a0` | 3.3b Owner fix: profit + calculator ek **Quick comparison calculator** button mein (New plan ke bagal) |
| 29 Dec 2026 | 22:21 | `8a8dbc8` | 4.1 Renewal reminder days (Super Admin setting, default 7) |
| 29 Dec 2026 | 22:40 | `c0ca6af` | 5.1 Saved monthly growth summary (logic + save, graph 5.2 mein) |
| 29 Dec 2026 | 23:00 | `a2e31ea` | 5.2 Growth graph on Income + Refresh + Last updated |
| 29 Dec 2026 | 23:22 | `062e1c4` | 6.1 library_versions migration + SQL test; Step 12 (Freeze) plan file ke end mein |
| 30 Dec 2026 | 15:32 | `8507d9c` | 6.2 Phone copy + version check on owner Students |
| 30 Dec 2026 | 15:55 | (ye commit) | 6.3 Phone copy + version check on all other owner/staff lists |

## Work in progress
None.

## Owner to-do (things only the owner can do)
- Phone par check karo (live login se abhi kisi ne nahi dekha): Settings → Free plan usage → Estimate System Calculator (1.1–1.4); Settings → Free plan usage kholne ke baad dashboard banner (2.1); Plans page ki comparison table (3.1); Plans → Edit plan popup ka "Kamai ka preview" (3.2); Plans → **Quick comparison calculator** button (3.3b: libraries / students / active users / Normal-Medium-Peak badlo, Supabase + Cloudflare red bars aur kamai / asli profit saath mein). Kuch galat lage to yahan likho.
- 4.1: Settings → **Renewal reminder** mein 3 / 7 / 15 din dabao (ya koi number 1–90 likh kar Save), phir Libraries par "Expiring in N days" filter ka naam aur list check karo.
- 5.2: Super Admin → **Income** kholo → "Har mahine library growth" card: graph dikhe, 6 / 12 / All dabao, **Refresh** dabao aur "Last updated" time badle. Phone + dark mode mein dekho. Freeze idea ke liye haan / na batao (upar "Owner ideas").
- **6.1 — SQL chalana hai (zaroori, 6.2 se pehle):** Supabase → SQL Editor → `supabase/migrations/20261229230000_library_versions.sql` ka poora text paste karke **Run**. Phir ek naya query: `NOTIFY pgrst, 'reload schema';` → Run. Dobara chalane se kuch nahi bigadta. Check (optional): `select public.lp_library_versions('<kisi library ki id>');` Super Admin login wale SQL Editor se nahi chalega (wahan auth.uid() khaali hai) — isliye check app 6.2 mein karega. Test file `supabase/tests/library_versions.test.sql` sirf throwaway database ke liye hai, live par mat chalao.
- **6.3 check (SQL ke baad):** Home, Seats, Fees, Expenses, Analytics, Messages, Waitlist ek baar kholo, 6 min baad dobara kholo → turant aani chahiye. Ek fee lo / seat badlo / kharcha daalo → wahi screen turant naya number dikhaye.
- **6.2 check (SQL chalane ke baad):** owner login → Students kholo → 6 min baad (ya app band karke) dobara kholo: list turant aani chahiye. Ek student add / edit karo → list mein turant dikhe. Upar "Database update needed" note dikhe to matlab 6.1 SQL abhi nahi chala. Logout → dobara login: list fir server se aati hai.

## Credit estimate (rough)
48 mini-steps, about **92.5–159 credits** in total. Steps 1–5 are small (≈ 13–24); Steps 6–11 are the big ones. Fixing bugs from live testing is extra.

## Step 1 — Estimate System Calculator upgrade  (≈ 5–9 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 1.1 | Assumptions summary box under Max capacity / Time until full | 1–2 | ✅ | 29 Dec 2026 | | Box in calculator summary: students/library, active %, activity mode, history months, photo %, growth %, response KB, DB per student/month. Pure fn `getAssumptionsSummary` + `src/test/estimate-assumptions.test.ts`; 3 calculator test files pass (17), typecheck, build. Files: `estimate-calculator.ts`, `EstimateCalculatorDialog.tsx`, 3 locales. Done by chat agent, pushed directly. Phone check by owner baaki. |
| 1.2 | Min–max per mode logic (Light/Medium/Peak) + tests, Supabase egress+DB size, Worker req/day, first limit | 2–3 | ✅ | 29 Dec 2026 | | `getActiveShareRange` (active % ±15, inside 10–100) + `calculateModeRanges` in `estimate-calculator.ts`: per mode min–max libraries/students (min = higher active %), egress GB/month, DB MB, Worker req/day, first limit (busy case). Logic only, no UI yet. Test `src/test/estimate-mode-ranges.test.ts` (7) + `estimate-calculator.test.ts` (12) pass, strict typecheck of new test. Full suite/build not run (chat agent). Pushed directly. |
| 1.3 | Min–max table UI in the dialog, 3 languages | 1–2 | ✅ | 29 Dec 2026 | | `ModeRangesTable` in `EstimateCalculatorDialog.tsx` (after summary, before Compare): rows Normal/Medium/Peak, columns libraries, students, Supabase egress/month + DB MB, Worker req/day, first limit (no Supabase requests/day); horizontal scroll + sticky Mode column on phone. Assumptions box shows **Active % range (min–max)** (e.g. 35–65%). Keys `estimateCalc.activeShareRange/range*` in 3 locales. Test added in `src/test/estimate-calculator-dialog.test.tsx`. Checks: full suite 57 files / 356 tests, typecheck, build, lint on changed files (0). Zero new load (browser maths only). Done by chat agent, pushed directly. Phone check by owner baaki. |
| 1.4 | Paid plan names + official monthly price constants with 'price checked on' date | 1–2 | ✅ | 29 Dec 2026 | | Constants in `estimate-calculator.ts`: `PAID_PLAN_PRICES` (Supabase Pro **$25/mo**, Cloudflare Workers Paid **$5/mo**, R2 pay-as-you-go **$0 base, pay per use**, each with official source URL), `PAID_PLAN_PRICE_CHECKED_ON = "2026-12-29"` (checked on supabase.com/pricing + developers.cloudflare.com Workers pricing), `CURRENT_MONTHLY_COST_INR = 0`, `getPaidPlanForMeter`, `getPaidPlanPrice`; `ModeRange.paidPlan`. 1.3 table has new column **Paid plan after that limit** (name + price) and a note "You pay ₹0 today … checked on 29 Dec 2026; extra usage costs extra". Keys `estimateCalc.rangeColPaidPlan/rangePrice*` in 3 locales. Tests: new `src/test/estimate-paid-plan-prices.test.ts` (3) + dialog test updated. Checks: full suite 58 files / 359 tests (run with `--maxWorkers=2`; at full parallel 2 tests timed out at 5 s from machine load, incl. unrelated restore-panel), typecheck, build, lint on changed files 0. Zero new load. Done by chat agent, pushed directly. Phone check by owner baaki. |

## Step 2 — Usage alerts 70% / 90%  (≈ 1–2 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 2.1 | Banner on Super Admin dashboard from already-loaded meters | 1–2 | ✅ | 29 Dec 2026 | | Pure `getUsageAlert` / `alertLevel` in new `src/lib/usage-alerts.ts` (70% amber, 90% red; DB size + every live meter with a limit; skips CPU-error count and failed sources; sorted by %). New `src/components/admin/UsageAlertBanner.tsx` at top of Super Admin dashboard (`admin.index.tsx`): reads only cached queries `platform-usage` + `platform-usage-meters` with `skipToken` = **zero extra calls**; shows meters + % and link "Open Free plan usage". Note: banner appears after Settings → Free plan usage has loaded the meters in this app session (no fetch on dashboard, by spec). Keys `usageAlert.*` in 3 locales. Test `src/test/usage-alerts.test.tsx` (7, incl. no-fetch check). Checks: full suite 59 files / 366 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. Done by chat agent, pushed directly. Phone check by owner baaki. |

## Step 3 — Plans comparison, earnings, profit, break-even  (≈ 3–6 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 3.1 | Plans comparison table with library count per plan | 1–2 | ✅ | 29 Dec 2026 | | New `src/components/admin/PlansComparison.tsx` on Super Admin → Plans (above the plan cards): plans as columns, rows Price, Duration (Monthly — plans table has no duration column, price is per month), Seats, Branches, Shifts, each feature ✓/–, **Libraries now**; total + "without a plan" line; sideways scroll on phone with sticky first column. Pure `countLibrariesPerPlan` in new `src/lib/plan-compare.ts` (no plan / deleted plan → withoutPlan). Counts come from the existing cached `useSubscriptionOptions` query (`["income","options"]`, live libraries only, 5 min staleTime, shared with Income → Record subscription): **no new kind of call**; on Plans page it is one small read (~75 rows: id, name, owner, plan_id, expiry) only when not already cached. Keys `planCompare.*` in 3 locales. Test `src/test/plans-comparison.test.tsx` (4). Checks: full suite 60 files / 370 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. Done by chat agent, pushed directly. Phone check by owner baaki. |
| 3.2 | Edit preview: old vs new price, earnings month/year for X libraries | 1–2 | ✅ | 29 Dec 2026 | | New `src/components/admin/PlanPricePreview.tsx` inside the Edit plan / New plan popup (`admin.plans.tsx`, above features): editable **X libraries** (default = libraries on that plan now, from 3.1 count), old price (edit only), new price (live from the price field), earnings / month and / year, and "₹N more / less per month than now". Pure `planPricePreview` in `src/lib/plan-compare.ts` (bad / negative input → 0). Keys `planPreview.*` in 3 locales. Test `src/test/plan-price-preview.test.tsx` (5). Also: `estimate-calculator-dialog.test.tsx` describe timeout 20 s (first dialog render timed out at 5 s only under full parallel load). Checks: full suite 61 files / 375 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. Zero new load. Done by chat agent, pushed directly. Phone check by owner baaki. |
| 3.3 | Real profit, paid-plan cost (USD→INR), break-even | 1–2 | ✅ | 29 Dec 2026 | | New `src/components/admin/PlanProfit.tsx` on Super Admin → Plans (below the comparison table): earnings / month (plan price × libraries on it, from 3.1 counts), server cost today (`CURRENT_MONTHLY_COST_INR` = ₹0), real profit, libraries to cover today's cost; "When a paid plan is needed": at how many libraries (calculator max capacity + 1, from calculator inputs saved on this phone, else defaults) and which plan, editable **1 USD in ₹** (default `DEFAULT_USD_TO_INR = 93.6`, `USD_TO_INR_CHECKED_ON = "2026-12-29"`, saved in localStorage `plan-profit-usd-inr:v1`), that plan's cost in ₹ (+$), profit on it, break-even libraries (cost ÷ average earning per paying library; no paying library → cheapest active paid plan; no price → "Set a plan price first"). Pure logic in new `src/lib/plan-profit.ts` (`planProfit`, `getPaidPlanNeed`, `normalizeUsdToInr`, `readCalculatorInputs`). Keys `planProfit.*` in 3 locales. Test `src/test/plan-profit.test.tsx` (7). Checks: full suite 62 files / 382 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. Zero new load. Done by chat agent, pushed directly. Phone check by owner baaki. |
| 3.3b | Owner fix: profit inside a Quick comparison calculator button | 1–2 | ✅ | 29 Dec 2026 | | Owner wanted 3.3 inside one button, not a card. Super Admin → Plans: new outline button **Quick comparison calculator** next to **New plan** opens the same Estimate calculator (libraries, students/library, owners, staff, active %, Normal/Medium/Peak, Supabase + Cloudflare meters with red bars, mode table, compare) plus a new **Library earnings and real profit** panel at the top of the results that follows the calculator values: earnings today, earnings at N libraries (avg earning per paying library × N), server cost = sum of base price of every paid plan needed (USD→INR, editable), real profit (red when negative), break-even libraries, and a Normal/Medium/Peak cost + profit list. Old profit card removed from the page. `EstimateCalculatorDialog` gets optional `profit` prop; `PlanProfit.tsx` rewritten as the panel; new `calculatorProfit` in `src/lib/plan-profit.ts`; Plans reads today's numbers only from the cached `platform-usage` query (no fetch). Keys `planProfit.*` reworked + `estimateCalc.quickButton/quickTitle/quickDescription` in 3 locales. Test `src/test/plan-profit.test.tsx` (8). Checks: full suite 62 files / 383 tests, typecheck, build, lint on changed files 0. Zero new load. Phone check by owner baaki. |

## Step 4 — Renewal reminder days  (≈ 1–2 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 4.1 | expiring_days in platform_settings (default 7), Super Admin setting, used by library-insights | 1–2 | ✅ | 29 Dec 2026 | | Super Admin → Settings: new **Renewal reminder** card — quick picks 3 / 7 / 15 days + any whole number 1–90 + Save. Saved as `platform_settings.expiring_days` (is_public = false, so only Super Admin can read/write via existing RLS; **no migration**, upsert creates the row). Missing / odd value → 7 (`parseExpiringDays`, `DEFAULT_EXPIRING_DAYS` in `src/lib/library-insights.ts`). New `useExpiringDays()` in `src/lib/platform-settings.ts` reads it through the same cached settings query (10 min), no extra call per screen. Libraries page (`admin.index.tsx`): ending-soon count, "Expiring in N days" filter label + list, empty text and card WhatsApp reminder now use the saved days (queries wait for the setting, days in query key). "Expected renewals" stays this-calendar-month (not tied to the 7 days). Keys `aSettings.renew*` in 3 locales; `sa27.empty.expiring` now uses {{days}}. Tests: 3 new in `src/test/library-insights.test.ts`. Checks: full suite 62 files / 386 tests, typecheck, build, lint on changed files 0. Phone check by owner baaki. |

## Step 5 — Growth dashboard  (≈ 3–5 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 5.1 | Saved monthly summary (rebuild only current month) + tests | 2–3 | ✅ | 29 Dec 2026 | | New `src/lib/growth-summary.ts` (pure): `GrowthMonth` {month, newLibraries, left, earnings}, `parseGrowthSummary` (odd / old version / gaps / future month → null = full rebuild), `growthRebuildPlan` (built today → use saved; else rebuild from the month of the last build; Refresh = force), `buildGrowthMonths`, `leftMonth` (earlier of plan-end-not-renewed and recycle bin), `firstDataMonth`, `mergeGrowthSummary` (frozen months kept), max 120 months. New `src/lib/growth-summary-queries.ts`: `loadGrowthSummary(client, {now, force})` reads `platform_settings.growth_summary`; rebuild = organizations (id, created_at, plan_expiry, deleted_at; fallback without deleted_at) + plan_history (mode, amount, created_at, only upi/cash, only from the rebuild month, pages of 1000), then upsert (is_public false, Super Admin RLS); save failure still returns the summary (`saved: false`). Hook `useGrowthSummary()` (key `["growth-summary"]`, 5 min) + `refresh()`. **Not on any screen yet** (5.2). No migration, no new text. Test `src/test/growth-summary.test.ts` (13, incl. fake-client checks: built today = 1 read only; older build reads only from the unfinished month; nothing saved = build all). Checks: full suite 63 files / 399 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. Load: see NEXT_PROMPT.md. |
| 5.2 | Monthly graph: new libraries, left, earnings | 1–2 | ✅ | 29 Dec 2026 | | New `src/components/admin/GrowthChart.tsx` on Super Admin → Income (after the profit/trend cards): `GrowthChartView` (pure) + `GrowthChart` (uses 5.1 `useGrowthSummary()`, no new maths). Shows **Last updated** (IST, `formatBuiltAt`), **Refresh** button (`refresh()` = rebuild this month now, spinner, toast), range 6 / 12 (default) / All, totals new / left / net (red when negative) / earnings, bar chart new vs left, bar chart earnings (₹), help line (left definition, left libraries' money stays in its months, past months never change), "not saved" note, loading / error + retry / empty. New pure helpers in `growth-summary.ts`: `growthWindow`, `growthTotals`, `formatBuiltAt`. Keys `growthChart.*` in 3 locales. Test `src/test/growth-chart.test.tsx` (6). Checks: full suite 64 files / 405 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. Load: same as 5.1 (1 small read on open, 5 min cache). Phone check by owner baaki. |

## Step 6 — Load saving  (≈ 14–24 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 6.1 | Migration: library_versions table + triggers + versions RPC + SQL test | 2–4 | ✅ | 29 Dec 2026 | | New migration `supabase/migrations/20261229230000_library_versions.sql` (idempotent): table `library_versions (org_id, table_name, version, updated_at)` PK (org_id, table_name), FK org on delete cascade, check on the 8 list names; RLS read = Super Admin or own `my_org_id()`, no write grants. `lp_bump_versions` (security definer, orgs sorted, skips deleted library) + statement-level trigger `trg_lp_version` with transition tables (`lp_version_ins/upd/del`) on students, bookings, payments, refunds (→ payments), seats, shifts, fee_plans, expenses, waitlist; update bumps old and new library when a row moves. RPC `lp_library_versions(p_org default null) → jsonb` all 8 lists (missing = 0), own library only, Super Admin any, signed-out / anon refused. SQL test `supabase/tests/library_versions.test.sql` (32 checks: one statement = +1, 0-row update no bump, move bumps both, freeze/refund, owner insert via RLS bumps, owner can't write/reset/call bump/read other library, super admin, anon, delete library forever). Checks: fresh local Postgres 18 + Supabase auth shim, all migrations (new one run twice), **all 11 SQL test files pass**; app: typecheck, full suite 64 files / 405 tests, build (no app code changed). **Owner must run the SQL** (Owner to-do). |
| 6.2 | Phone cache + version check layer, first on owner Students | 2–4 | ✅ | 30 Dec 2026 | | New `src/lib/version-cache.ts` (reusable for 6.3): `parseVersions` (8 lists, whole numbers ≥ 0, else null = full reload), `canUseCopy` (only exact same number), `fetchVersions` (RPC `lp_library_versions({p_org})`, **one call shared for 3 s** by all lists on a screen; PGRST202/42883 → "missing", other error / throw / odd → "error"), `loadWithVersionCheck` (same version → phone copy, else download; saves with the version read **before** download; `cacheable:false` never saves), localStorage `lp.vc1:<user>:<org>:<list>:<sub>`, max 20 per library+list (oldest dropped), storage full → clear all, broken copy → removed, `clearVersionCache`. `useStudents` (`student-queries.ts`) now goes through it (`sub` = branch:view:page; search pages not saved; staleTime 5 min unchanged) and returns `source` + `check`. `signOut` + `SIGNED_OUT` event clear all copies (`auth.tsx`). Students page passes `branch.org_id` and shows "Database update needed" + `versionCache.needsSql` when the RPC is missing. Key `versionCache.needsSql` in 3 locales. Test `src/test/version-cache.test.ts` (12). Checks: full suite 65 files / 417 tests (`--maxWorkers=3`), typecheck, build, lint on changed files 0. No migration. Phone check by owner baaki (needs 6.1 SQL). |
| 6.3 | Same layer on all other owner/staff lists | 2–4 | ✅ | 30 Dec 2026 | | `version-cache.ts`: `also` lists + `sig` ("12.40.7", copy used only if main version AND sig exactly same; old single-list copy never used for a multi-list read), `keep` (don't save e.g. table-missing answers), shape checks `isRows` / `isRowsPage` / `isReadyRows` / `isNum` / `isObjMap` / `hasRowArrays`, `shortHash` (id-set keys). New `src/lib/versioned-query.ts`: `versioned()` wrapper (no library / not signed in / RPC missing or failed → plain server load) + branch → library map (`rememberBranchOrgs`, filled in `branch-context.tsx` during render; `forgetBranchOrgs` on logout + SIGNED_OUT). Wrapped: shifts, seats, active bookings, seat dues (`branch-queries`); fee plans; waitlist; dues, attention count, month collected, payments list (no search) (`booking-queries`); active count, running bookings, due soon, today payments, month expenses, expenses list (`home-queries`); analytics; message recipients; refunds; student money (Students chips); FixEntries recent bookings / payments; last-month report. Date-based lists carry today in the key. staleTime not changed (6.5). Test `src/test/versioned-lists.test.ts` (8). Checks: 66 files / 425 tests, typecheck, build, lint on changed files 0. No migration. |
| 6.4 | Replace live-sync.ts, remove Realtime (new migration), keep lock-opens behaviour | 2–3 | ⬜ | | | |
| 6.5 | staleTime 5 min everywhere + Refresh / pull-to-refresh on every list | 2–3 | ⬜ | | | |
| 6.6 | Offline label, save-failure retry, trim columns | 2–3 | ⬜ | | | |
| 6.7 | Reports cached once a day + before/after load numbers in NEXT_PROMPT.md | 2–3 | ⬜ | | | |

## Step 7 — Push and cron foundation  (≈ 9.5–19 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 7.1 | push_subscriptions migration + VAPID secrets + 'Turn on notifications' + test push | 3–5 | ⬜ | | | |
| 7.2 | Cron scheduled handler + wrangler trigger + chunk endpoint (≤10 pushes) | 2–4 | ⬜ | | | |
| 7.3 | Rate-limit counters (Rate Limiting binding / Durable Object, check free plan) | 1–3 | ⬜ | | | |
| 7.4 | Owner → student library announcements + push saved as announcement | 2–4 | ⬜ | | | |
| 7.5 | Super Admin daily usage-alert push | 1–2 | ⬜ | | | |
| 7.6 | JWT expiry 24 h: explain to owner (doc + owner to-do, no code) | 0.5–1 | ⬜ | | | |

## Step 8 — Student login and safety  (≈ 17–28 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 8.1 | Migration: student role, RLS, students.pin_check, session_version, lock fields + SQL tests | 3–5 | ⬜ | | | |
| 8.2 | Worker login: phone + 6-digit PIN, HMAC password, multi-match chooser | 3–5 | ⬜ | | | |
| 8.3 | Escalating PIN lock (5 min → 15 → 30 → 60) with countdown | 2–3 | ⬜ | | | |
| 8.4 | Device key, shared phone (1–3), self phone move once / 30 days, owner Reset phone | 3–5 | ⬜ | | | |
| 8.5 | session_version instant logout + PIN at every check-in setting (default on) | 2–3 | ⬜ | | | |
| 8.6 | Spam limits + daily fake-attempt count | 2–3 | ⬜ | | | |
| 8.7 | Student app shell (only allowed screens), 3 languages | 2–4 | ⬜ | | | |

## Step 9 — Seat map, booking, approve/reject  (≈ 10–17 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 9.1 | Public free-seat map per shift, Cloudflare cache ~1 min | 2–4 | ⬜ | | | |
| 9.2 | Booking request form via Worker, photo + screenshot to R2, UTR | 3–5 | ⬜ | | | |
| 9.3 | Owner Approve (transaction, seat re-check per shift, creates login, WhatsApp) / Reject (reason, R2 delete) | 3–5 | ⬜ | | | |
| 9.4 | Auto-reject after 7 days + cleanup; renewal uses same flow; '2 requests' label | 2–3 | ⬜ | | | |

## Step 10 — QR check-in / check-out  (≈ 13–20 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 10.1 | Library QR + scan routing (check in/out, book, fee expired) | 2–3 | ⬜ | | | |
| 10.2 | Worker check-in rules engine (always-on + owner extra checks + pass count) + tests | 3–5 | ⬜ | | | |
| 10.3 | Location (150 m, 50–500) + up to 4 Wi-Fi IPs settings UI | 2–3 | ⬜ | | | |
| 10.4 | Changing QR (30 s) on owner device | 2–3 | ⬜ | | | |
| 10.5 | Per-student time windows, night shift, 3 in/out pairs, 2-min repeat block | 2–3 | ⬜ | | | |
| 10.6 | Today's attendance screen: photo, checks passed, Shared phone tag, refresh + 2 h auto | 2–3 | ⬜ | | | |

## Step 11 — Reminders, absent, leave, holidays, archive  (≈ 16–27 credits)
| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 11.1 | Cron: reminder 30 min after shift start + Absent at shift end | 3–4 | ⬜ | | | |
| 11.2 | Manual Present, leave (monthly limit), library holiday + push + announcement + WhatsApp share | 2–4 | ⬜ | | | |
| 11.3 | 'I was present' requests + correction rows | 2–4 | ⬜ | | | |
| 11.4 | Archive job: >5 days → R2 month file per library, one library per request | 3–5 | ⬜ | | | |
| 11.5 | View old records via Worker (student sees own only), filter, download | 2–4 | ⬜ | | | |
| 11.6 | Archive in backup/restore, delete library, 30-day purge | 3–4 | ⬜ | | | |
| 11.7 | Attendance % in student record + monthly report | 1–2 | ⬜ | | | |

Status: ⬜ not started · 🟡 in progress · ✅ done · ⏸ waiting for owner

## Step 12 — Library Freeze + full library backup / restore  (≈ 7–11 credits) — owner idea, 29 Dec 2026
Owner ne kaha (29 Dec 2026): jo library ~3 mahine se pay nahi kar rahi, wo **Frozen** section mein jaaye. Uska poora data (library + students + bookings + payments …) backup ho kar **Cloudflare R2** par save ho, aur Supabase se hata diya jaaye (Supabase par load na pade). Library wapis pay kare to **Unfreeze** = R2 se data wapis Supabase mein, phir students add / edit / remove sab normal. Super Admin ke liye **ek button** se poori library ka backup / restore / import (students ke saath).
Pehle se hai: Step 14A backup (JSON file download), 14C restore (sirf **missing** rows wapis daalta hai, purani rows nahi badalta), recycle bin. Isliye freeze / unfreeze alag banana padega.
Kab: Step 6 ke baad (R2 + chunked Worker jobs Step 7 / 11 jaisa). Growth graph (Step 5) par asar nahi: purani kamai purane mahino mein rehti hai. **Pehle 12.1 mein spec likho aur owner se haan lo.**

| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 12.1 | Spec in `plan/SPEC-v5.md`: kab freeze (3 mahine? Super Admin button ya auto), kya R2 mein jaata hai (photos already R2), frozen library ka login / lock screen, growth summary mein frozen = "left"?, unfreeze kaun karta hai | 0.5–1 | ⬜ | | | |
| 12.2 | Freeze job: library ka poora data R2 par ek file (chunked Worker, ≤10 ms CPU / ≤50 calls), file verify (count + checksum) | 2–3 | ⬜ | | | |
| 12.3 | Verify ke baad hi Supabase se data hatana + Super Admin **Frozen** section (list, size, freeze date) | 1–2 | ⬜ | | | |
| 12.4 | Unfreeze: payment ke baad R2 se wapis Supabase (same ids, receipts, invoice numbers), phir normal add / edit / remove | 2–3 | ⬜ | | | |
| 12.5 | Super Admin ek button: poori library backup / restore / import (replace mode, students ke saath) + SQL test | 1.5–2 | ⬜ | | | |

## Step 13 — Library name by owner + unique library code  (≈ 3–6 credits) — owner idea, 30 Dec 2026
Owner ne kaha (30 Dec 2026): jaise library banegi, owner **khud apni library ka naam badal paye** (apna naam daal sake), aur wahi naam **invoice / receipt / price list / header** sab jagah aaye. Aur **har library ka ek unique code** ho (serial number jaisa, e.g. `LP-0001`), jisse Super Admin library **search** kar sake aur us library ka **data nikaal** sake.
Abhi kya hai (code dekh kar, 30 Dec 2026): owner Settings mein sirf **branch** ka naam badal sakta hai (jaise "Main Branch"). **Library** ka naam (`organizations.name`) Super Admin banata hai; invoice PDF par library naam + branch naam dono chhapte hain. Har branch ka ek number `branches.branch_no` hai (invoice prefix `LIB<branch_no>`), par **library (organization) ka koi code nahi** hai.
Kab: Step 6 ke baad, Step 12 se pehle ya saath (chhota kaam). **Pehle 13.1 mein spec likho aur owner se haan lo.**

| # | Mini-step | Est. credits | Status | Date | Real credits | Result / tests / files |
|---|---|---|---|---|---|---|
| 13.1 | Spec in `plan/SPEC-v5.md`: naam ki limit (2–80 letters), kitni baar badal sakte, purane invoices par purana naam rahe ya naya; code ka format (`LP-0001`), kabhi na badle, delete ke baad dobara use na ho | 0.5 | ⬜ | | | |
| 13.2 | Migration + SQL test: `organizations.library_code` (unique, auto serial, purani libraries ko bhi code mile) + owner apni library ka naam badal sake (RPC, sirf apni library, audit log) | 1–2 | ⬜ | | | |
| 13.3 | Owner Settings: "Library name" edit; header, invoice PDF, receipt message, price list mein naya naam; code bhi Settings mein dikhe | 1–2 | ⬜ | | | |
| 13.4 | Super Admin: Libraries list mein code dikhe, code / naam / phone se search, code se library kholo + uska backup (existing 14A) nikaalo | 0.5–1.5 | ⬜ | | | |
