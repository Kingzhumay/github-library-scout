# Goal aur owner ka perspective

LibraryPro India ki study libraries aur reading rooms ke liye multi-tenant, phone-first installable web app (PWA) hai. Owner seats, students, bookings aur fees sambhale; platform owner libraries aur subscription plans sambhale. Chhota budget, free-tier-friendly services aur simple day-to-day use primary priorities hain.

## Kaun use karega
- **super_admin:** user khud, mostly laptop. Libraries/owner accounts create karna, plans/trials/expiry/suspension, announcements aur platform income.
- **owner:** phone, one owner ke multiple branches ho sakte hain. Students, seats/shifts/bookings, cash/UPI records aur related tools.
- **staff:** owner ka employee, later screens; assigned branches aur permission flags ke hisaab se access.
- **Students:** login nahi karte.

## Intended journey (abhi implemented nahi)
Super admin plan aur library create kare → owner ko once-only generated credentials mile → mobile/password se first login → password change mandatory → session retain ho → role ke sahi panel mein jaye → owner branch ke students/bookings/payments sambhale. Expired/suspended plan par reads allowed, restricted writes blocked aur admin contact dikhe.

## Product boundaries
- No public signup, no online payment gateway. Cash/UPI payment sirf record hota hai.
- English, Hindi, Hinglish; simple tap-friendly interface, dark mode.
- Apna free Supabase, private R2 student photos, B2 second backup copy; no Lovable Cloud.
- Play Store ka budget nahi bataya gaya. Abhi web/PWA direction ki recommendation di gayi; native Expo app add karne ki approval nahi mili.
- Incremental work: pehle narrow approved slice, phir stop. Mobile promotion ya credits ko available unrestricted budget na samjhein.

Detailed fields/rules original Prompt 1 mein hain; later decisions uske conflicting parts ko override karte hain.
