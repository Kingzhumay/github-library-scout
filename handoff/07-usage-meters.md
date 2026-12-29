# Free plan usage meters (Super Admin → Settings)

Code: `src/lib/usage-meters.ts` (limits, reset times, parsing), `src/lib/usage-meters.functions.ts` (server), `src/components/admin/UsageCard.tsx`.

The database size meter works without any setup (RPC `lp_platform_usage`). The Supabase and Cloudflare meters need read-only tokens as **Cloudflare Worker secrets** (Workers & Pages → LibraryPro worker → Settings → Variables and Secrets → type **Secret**). Never put them in Git or browser code.

## Supabase (egress, cached egress, file storage, MAU, Edge Function calls, Realtime messages, Realtime peak)
1. supabase.com/dashboard/account/tokens → create a **scoped** access token for your organisation with **billing read** and **usage/analytics read** only.
2. Organisation slug: dashboard → Organization settings (the slug in the URL `/org/<slug>`).
3. Secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_ORG_SLUG`.
Reset = Supabase billing cycle end (from `/v2/organizations/{slug}/billing/subscription`). File storage and database size never reset.

## Cloudflare (Worker requests today, CPU limit errors today, R2 storage, R2 Class A / Class B)
1. dash.cloudflare.com → My Profile → API Tokens → Create Custom Token → permission **Account → Account Analytics → Read**, only your account.
2. Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (if missing, `R2_ACCOUNT_ID` is used).
Worker requests (100,000/day) reset 00:00 UTC = 05:30 IST. R2 Class A (1M) / Class B (10M) reset on the 1st of the month UTC. R2 storage (10 GB) never resets.

Bars turn red from 70%. The card calls the APIs at most once per 10 minutes per open phone (plus the Refresh button).
