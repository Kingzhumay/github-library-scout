# LibraryPro — yahan se shuru karein

Updated: 24 December 2026. Yeh folder doosre Lovable/agent ko context dene ke liye hai. **App abhi frontend preview hai, production-ready management system nahi.** Is handoff step mein app functionality nahi badli.

> **Naya (24 Dec):** agla agent pehle root [`NEXT_PROMPT.md`](../NEXT_PROMPT.md) padhe — usme ek hi direction aur agla step hai. Database foundation: [05-database-foundation.md](05-database-foundation.md).

## Padhne ka order
1. [Goal aur owner ka perspective](01-goal.md)
2. [Verified current status aur code map](02-current-status.md)
3. [Remaining work aur small-step order](03-remaining-work.md)
3a. [Database foundation — likha + tested, apply nahi hua](05-database-foundation.md)
4. [Decisions, constraints aur unresolved choices](04-decisions.md)
5. [Original uploaded Prompt 1](spec/prompt-1-original.txt)
6. [Design screenshots](screenshots/README.md)
7. [User/assistant chats](chats/conversation.md), [available export with tool summaries](chats/available-export.txt), [is handoff ki continuation](chats/handoff-continuation.md)
8. Root `AGENTS.md` aur `roadmap.md`.

## Doosre Lovable ko dene wala prompt
> Is repository mein pehle handoff/README.md aur uske linked documents, original spec, chats aur screenshots padho. Code inspect karke current status verify karo. LibraryPro ka existing design, languages aur navigation preserve karo. Lovable Cloud enable mat karo: owner apna Supabase connect karega. Original spec mein backend foundation tha, lekin later user instruction ne pehle step ko frontend-only kiya. Poora remaining project ek saath mat banao. Pehle goal, actual completion aur next smallest step batao; meri approval aur credit budget ke hisaab se sirf wahi step karo. Hosting/Edge Function stack mismatch resolve kiye bina architecture mat badlo. Credentials ya real data invent mat karo.

## GitHub aur handoff boundaries
Files repository mein commit ki jaati hain. Connected Git sync unhe GitHub bhejta hai; agent GitHub connection/sync status inspect nahi kar sakta. Owner Project settings → Git mein delivery check kare. Private repo ki privacy preserve karein; chats/screenshots public publish karne ki permission is request se nahi milti.

Doosre Lovable ko repo padhne ka access chahiye. Naya project existing repo se direct Git sync link nahi kar sakta. Supported import menu available ho toh repository ZIP import kiya ja sakta hai; migration ke dauran apna Supabase/no-Cloud constraint dobara explicitly batayein. Yeh handoff auto-import ya same-repo reconnection ka promise nahi karta.

- `06-r2-photos.md` — R2 student photos setup (bucket, token, Worker secrets, CORS).
