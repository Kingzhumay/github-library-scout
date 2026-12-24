# R2 student photos — setup (Step 7b)

Code: `src/lib/student-photo.functions.ts` (server), `src/lib/student-photos.ts` (browser), `src/lib/photo-helpers.ts` (shared rules).

## 1. Bucket (private)
Cloudflare dashboard → **R2 Object Storage** → **Create bucket** (e.g. `librarypro-photos`). Public access / r2.dev URL **band rakho**. Photos sirf signed URLs se khulti hain (read 1 ghanta, upload 10 minute).

## 2. API token
R2 → **Manage R2 API Tokens** → **Create API token** → permission **Object Read & Write**, sirf is bucket tak. Isse milte hain: Access Key ID, Secret Access Key. Account ID R2 overview page par dikhta hai.

## 3. Worker secrets (repo/browser mein kabhi nahi)
Workers & Pages → LibraryPro worker → **Settings → Variables and Secrets** → Add, type **Secret**:
- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET` (bucket ka naam)

Ya CLI: `wrangler secret put R2_SECRET_ACCESS_KEY` (har ek ke liye). Server function Supabase ke liye `VITE_SUPABASE_URL` + `VITE_SUPABASE_PUBLISHABLE_KEY` hi use karta hai (caller ka token, RLS lagta hai); service role key yahan nahi lagti.

## 4. CORS rule (zaroori — browser seedha R2 par PUT karta hai)
R2 → bucket → **Settings → CORS Policy → Add CORS policy** → JSON:

```json
[
  {
    "AllowedOrigins": ["https://<your-worker>.<your-subdomain>.workers.dev"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

- Origin bilkul wahi likho jo browser address bar mein hai: `https://` ke saath, aakhir mein `/` nahi.
- Baad mein custom domain aaye to usko bhi `AllowedOrigins` mein jodo (purana workers.dev bhi rakh sakte ho).
- Local dev ke liye chahiye to `http://localhost:3000` (ya jo port ho) bhi jodo.
- CORS galat ho to upload par browser console mein "CORS" error aata hai aur app "Photo action failed" dikhata hai; student bina photo save ho jaata hai.

## Flow
1. Form mein Camera / Gallery → `browser-image-compression`: 480px WebP < 40 KB, phir usi se 96px thumb < 8 KB.
2. Student save (naya ho to insert → id).
3. `prepareStudentPhotoUpload`: caller ka session verify, RLS se student read (org/branch access), `has_flag('can_add_students')`, `branch_writable()` (plan expire/suspend nahi) → do signed PUT URLs.
4. Browser dono files PUT karta hai, phir `students.photo_path` / `thumb_path` update (RLS).
5. Lists: `getStudentPhotoUrls` (size `thumb`, page ke ids, max 50) → signed GET; image fail → initials. Edit form full photo dikhata hai.
6. Delete forever: `deleteStudentForever` → R2 se dono objects DELETE (404 ok) → row delete (RLS). R2 fail ho to row nahi hatti.

## Known limits
- Plan expired/suspended ho to photos ke read URLs bhi nahi milte (initials dikhte hain) — task ki requirement.
- Safari ke kuch versions canvas se WebP nahi banate; tab file PNG/JPEG ban sakti hai (key `.webp` hi rehti hai, Content-Type sahi jaata hai). Size limit phir bhi check hoti hai; bada ho to "Could not shrink" error.
- 30-din recycle bin auto purge job abhi nahi hai (manual delete forever photos ke saath chalta hai).
