/** Step 13E-2: referral links (/join?ref=CODE) and the Super Admin's Add library prefill. */

/** Same alphabet as public.lp_new_referral_code(): no 0/O, 1/I. */
export const REF_CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/;

export function normalizeRefCode(s: string | null | undefined): string {
  return (s ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function isValidRefCode(s: string | null | undefined): boolean {
  return REF_CODE_RE.test(normalizeRefCode(s));
}

export type JoinDetails = {
  ref: string;
  libraryName: string;
  ownerName: string;
  mobile: string;
  city: string;
};

/** Link the Super Admin taps in WhatsApp: opens Add library with these details filled. */
export function joinAdminUrl(origin: string, d: JoinDetails): string {
  const q = new URLSearchParams({ join: "1" });
  if (isValidRefCode(d.ref)) q.set("ref", normalizeRefCode(d.ref));
  if (d.libraryName.trim()) q.set("lib", d.libraryName.trim().slice(0, 120));
  if (d.ownerName.trim()) q.set("owner", d.ownerName.trim().slice(0, 120));
  if (d.mobile) q.set("mobile", d.mobile.replace(/\D/g, "").slice(-10));
  if (d.city.trim()) q.set("city", d.city.trim().slice(0, 80));
  return `${origin.replace(/\/$/, "")}/admin?${q.toString()}`;
}

/** Add library prefill from ?join=1&... ; null when the link isn't a join link. */
export function readJoinPrefill(search: string): JoinDetails | null {
  const q = new URLSearchParams(search);
  if (q.get("join") !== "1") return null;
  const ref = normalizeRefCode(q.get("ref"));
  return {
    ref: REF_CODE_RE.test(ref) ? ref : "",
    libraryName: (q.get("lib") ?? "").trim().slice(0, 120),
    ownerName: (q.get("owner") ?? "").trim().slice(0, 120),
    mobile: (q.get("mobile") ?? "").replace(/\D/g, "").slice(-10),
    city: (q.get("city") ?? "").trim().slice(0, 80),
  };
}

export const JOIN_PARAMS = ["join", "ref", "lib", "owner", "mobile", "city"] as const;
