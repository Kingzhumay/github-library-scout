# Decisions aur constraints

## User decisions — preserve
- **Never enable Lovable Cloud.** Owner apna free Supabase connect karega later. Photos R2, not Supabase Storage; second backup B2, not Google Drive.
- Small approved steps only. Original step cap 4 credits, later 1-credit ask, latest available budget 5 credits. Agent exact per-step credit stop guarantee nahi kar sakta; broad full build start na karein.
- Dates/time: Asia/Kolkata. Recycle bin purge after 30 days including photos. Audit logs after 90 days (original spec).
- Seat explicit End booking/Mark as left tak booked. Invoice sequence branch-wise LIB1-0001, no duplicate. Student Excel/CSV import. First super_admin seed script.
- No online gateway; cash/UPI recorded only. ~~Students no login~~ → **29 Dec 2026 (spec v5, owner approved): students get a login** (phone + 6-digit PIN via the Worker, created on first booking approval; Step 8, `plan/SPEC-v5.md`). Database base: `student_logins` (8.1a, 31 Dec 2026). Staff future role/screens.
- Owner wanted Cloudflare Pages from GitHub, no domain yet.

## Hosting decision — owner ne 24 Dec 2026 ko final kiya
Owner: "github to already cloudflare se connect he ho jaiga to host whi rakhengay". **Hosting = Cloudflare, GitHub se connected. TanStack Start ka default Cloudflare Worker deployment rakho.** Server kaam (create-owner, R2 signed URLs) **TanStack Start server functions** mein chalega, Supabase Edge Functions mein nahi.
- Public vars (browser): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` — Cloudflare project ke build/environment variables mein, repo mein nahi.
- Server-only secrets (`SUPABASE_SERVICE_ROLE_KEY`, R2 keys): sirf Cloudflare Worker secrets. Kabhi browser, Git ya chat mein nahi.
- Neeche wala mismatch section ab history hai; Step 3 decided.

## (History) Stack mismatch — ab resolved
Original spec requested plain React/Vite and Supabase Edge Functions. Actual supported scaffold is TanStack Start with SSR/server entry and default Cloudflare Worker deployment. Current stack convention places authenticated server work in Start server functions/routes, not Supabase Edge Functions. Owner's Pages/Edge Function preference is **not silently replaced or already implemented**. Resolve hosting/function placement with the owner before backend or deployment; do not migrate router/framework just to match the words in the initial brief.

Original spec ended with backend foundation request. Later user instruction explicitly narrowed step 1 to frontend-only, no backend. That later scope wins; remaining database/auth/R2 work is intentional, not completed.

## Design and code rules
Background #F2F2F0, white surfaces, ink #111111, muted #6B6B6B; orange #FFB05A → #F58A1F. Plus Jakarta Sans, 20px cards, soft shadows, lucide stroke 1.75, tap targets ≥44px, dark mode, no emoji/heavy borders.

Mobile pill 72px, edges 16px/safe areas, four tabs + raised 64px centre button, rotation 45° when open. Owner Home/Seats/Students/Fees; admin Libraries/Plans/Announce/Income with sidebar ≥1024px. Main content bottom allowance 120px; keyboard/full-screen forms hide pill.

All new user-facing text uses react-i18next with all three locale files. Shared tabs/actions stay in `src/lib/nav.ts`. Service worker only registered from `src/lib/register-sw.ts`, never previews/dev. Follow `AGENTS.md`; do not hand-edit generated route tree/lockfiles.

## Free-tier/data rules
Select only required columns, no select *. 30-row pagination. Counts `head: true`; no polling or realtime; query staleTime 5 minutes, pull-to-refresh. No browser/device storage for persisted business records.

R2 private bucket: authorized signed URLs, secret keys server-only. `<org>/<branch>/<student>.webp` plus thumbnail, originals compressed 480px WebP <40 KB, thumbs 96px <8 KB, list thumbs only, image-failure initials fallback. No keys in frontend/Git/chats. Original browser-image-compression requirement not implemented.

## Historical advice is not a new requirement
Earlier chat discussed native mobile promotion; no native app was approved or built. Do not create one just to consume promotional credits. Historical credit balances and assistant installation statements are not current guarantees. PWA install still needs production testing.
