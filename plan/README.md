# LibraryPro plan — START HERE (every AI, every time)

This folder tells any AI (Lovable, Codex, Claude, Cursor…) **what to build, where to start, how much to do in one message, and how to save work to GitHub** so the next AI can continue without asking.

## 1. Vision in one paragraph
LibraryPro is a phone-first PWA for Indian study libraries. Owners manage seats, shifts, students, bookings and fees; a Super Admin manages libraries and plans; next, **students get their own login** to book a seat, pay, and check in/out with a QR. Everything must run on **free plans only** (owner's own Supabase + Cloudflare Worker + R2) for **75 libraries × ~85 students at peak**. The owner never wants to pay for servers. Load saving is the top rule.

## 2. Read in this order (before touching code)
1. This file.
2. `plan/PROGRESS.md` — find the **Current mini-step** and any **Work in progress** note.
3. `plan/SPEC-v5.md` — the full spec. Read the step that the current mini-step belongs to, plus "The main goal" and "Decisions" sections.
4. Root `AGENTS.md` (Lovable rules), `NEXT_PROMPT.md` (latest dated change notes), `handoff/04-decisions.md`.
5. Only the code files the current mini-step touches.

## 3. Where to start
Always at the **Current mini-step** in `plan/PROGRESS.md`. Never pick a different one, never skip ahead, never redo a ✅ one. If PROGRESS says "Work in progress", finish that first.

## 4. How much to do in one message
- **One mini-step per message.** Each mini-step is sized to fit in one AI message (≈1–5 credits).
- If a mini-step turns out bigger, **split it first**: write the parts (e.g. 6.2a, 6.2b) into PROGRESS.md, do only the first part, save, stop.
- Never build features that are not in the spec. Unclear? Ask the owner and stop.

## 5. Save to GitHub after every mini-step (so credits running out never loses work)
This repo is connected to Lovable. **Every finished Lovable message is committed and pushed to `main` automatically.** Other AIs must commit and push to `main` themselves after each mini-step. So:
- Keep the app **working at the end of every message** (typecheck + tests + build pass). Half-built code must not break existing screens: keep it unused or behind a setting that is off.
- **In the same message**, update `plan/PROGRESS.md`:
  - tick the mini-step (✅), add date, one-line result, tests run, files changed
  - move **Current mini-step** to the next one
  - if anything is left half-done, write it under **Work in progress** (what is done, what is left, which files)
  - write anything the owner must do by hand (run SQL, add secret) under **Owner to-do**
- Add one dated line at the top of the change notes in `NEXT_PROMPT.md` (same style as the existing ones).
- Never force-push, rebase or squash pushed commits. Never put secrets in the repo.
- Commit message format: `Step 6.2: version cache layer (owner Students)`.

## 6. End of every message — report and stop
Tell the owner in simple Hinglish, short: what was done, where to see it, what they must do (if any), credits estimate for the next mini-step. Then **stop and wait** for "continue / aage badho".

## 7. If you are a new AI picking this up
Trust `plan/PROGRESS.md` + git history over chat memory. Check that the last ✅ mini-step really exists in code (quick look). If PROGRESS and code disagree, write the difference under **Work in progress**, tell the owner, and fix only that first.

## 8. Hard rules (never break)
- Never enable Lovable Cloud. Database = owner's own Supabase. Photos/archives = Cloudflare R2. Secrets = Worker secrets only.
- New DB changes = new idempotent migration file + SQL test; owner runs it in Supabase SQL Editor + `NOTIFY pgrst, 'reload schema';`. App shows "Database update needed" until then.
- No new Realtime, polling or short staleTime (Step 6 removes the old ones).
- All text in `en`, `hi`, `hinglish`. IST dates. Keep existing design, phone-first, dark mode.
- Every Worker task: ≤ 10 ms CPU, ≤ 50 outside calls. Big jobs in chunks.
