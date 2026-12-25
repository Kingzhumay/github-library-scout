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

// ---- Step 13E-4: owner's "My referrals" page ------------------------------------------

/** The link a library shares: /join?ref=CODE on this site. */
export function referralLink(origin: string, code: string): string {
  return `${origin.replace(/\/$/, "")}/join?ref=${encodeURIComponent(normalizeRefCode(code))}`;
}

export type ReferralStatus = "pending" | "earned" | "used" | "void";

export type ReferralRow = {
  id: string;
  library_name: string | null;
  city: string | null;
  joined_at: string | null;
  status: ReferralStatus;
  amount: number;
  earned_at: string | null;
  used_at: string | null;
};

const STATUSES: readonly ReferralStatus[] = ["pending", "earned", "used", "void"];

type RawReferral = Partial<Record<keyof ReferralRow, unknown>>;

/** Rows from lp_my_referrals() (or the Super Admin's direct read), cleaned up. */
export function toReferralRows(data: unknown): ReferralRow[] {
  if (!Array.isArray(data)) return [];
  return (data as RawReferral[]).map((r) => {
    const status = STATUSES.includes(r.status as ReferralStatus)
      ? (r.status as ReferralStatus)
      : "pending";
    const amount = Number(r.amount);
    return {
      id: String(r.id ?? ""),
      library_name: (r.library_name as string | null) ?? null,
      city: (r.city as string | null) ?? null,
      joined_at: (r.joined_at as string | null) ?? null,
      status,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
      earned_at: (r.earned_at as string | null) ?? null,
      used_at: (r.used_at as string | null) ?? null,
    };
  });
}

export type ReferralSummary = {
  joined: number;
  pending: number;
  earned: number;
  used: number;
  /** ₹ earned and not yet used (before subtracting pending payment requests). */
  earnedAmount: number;
  /** ₹ already taken off this library's own payments. */
  usedAmount: number;
};

export function summarizeReferrals(rows: readonly ReferralRow[]): ReferralSummary {
  const s: ReferralSummary = {
    joined: 0,
    pending: 0,
    earned: 0,
    used: 0,
    earnedAmount: 0,
    usedAmount: 0,
  };
  for (const r of rows) {
    if (r.status === "void") continue;
    s.joined += 1;
    if (r.status === "pending") s.pending += 1;
    if (r.status === "earned") {
      s.earned += 1;
      s.earnedAmount += r.amount;
    }
    if (r.status === "used") {
      s.used += 1;
      s.usedAmount += r.amount;
    }
  }
  return s;
}

/** YYYY-MM-DD in India time from a timestamp, for formatDate(). */
export function istDate(ts: string | null | undefined): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

// ---- Step 13E-4b: Super Admin referrals list ------------------------------------------

type OrgRef = {
  id?: string | null;
  name?: string | null;
  city?: string | null;
  phone?: string | null;
  referral_code?: string | null;
  referred_at?: string | null;
  deleted_at?: string | null;
} | null;

export type AdminReferralRow = {
  id: string;
  status: ReferralStatus;
  amount: number;
  created_at: string | null;
  joined_at: string | null;
  earned_at: string | null;
  used_at: string | null;
  referrer: {
    id: string;
    name: string | null;
    city: string | null;
    code: string | null;
    deleted: boolean;
  };
  referred: {
    id: string;
    name: string | null;
    city: string | null;
    phone: string | null;
    deleted: boolean;
  };
};

type RawAdminReferral = {
  id?: unknown;
  status?: unknown;
  amount?: unknown;
  created_at?: unknown;
  earned_at?: unknown;
  used_at?: unknown;
  referrer_org_id?: unknown;
  referred_org_id?: unknown;
  referrer?: OrgRef | OrgRef[];
  referred?: OrgRef | OrgRef[];
};

const one = (o: OrgRef | OrgRef[] | undefined): NonNullable<OrgRef> =>
  (Array.isArray(o) ? o[0] : o) ?? {};
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** referral_rewards rows joined with both libraries (Super Admin read), cleaned up. */
export function toAdminReferralRows(data: unknown): AdminReferralRow[] {
  if (!Array.isArray(data)) return [];
  return (data as RawAdminReferral[]).map((r) => {
    const a = one(r.referrer);
    const b = one(r.referred);
    const status = STATUSES.includes(r.status as ReferralStatus)
      ? (r.status as ReferralStatus)
      : "pending";
    const amount = Number(r.amount);
    return {
      id: String(r.id ?? ""),
      status,
      amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
      created_at: str(r.created_at),
      joined_at: str(b.referred_at) ?? str(r.created_at),
      earned_at: str(r.earned_at),
      used_at: str(r.used_at),
      referrer: {
        id: String(a.id ?? r.referrer_org_id ?? ""),
        name: str(a.name),
        city: str(a.city),
        code: str(a.referral_code),
        deleted: !!a.deleted_at,
      },
      referred: {
        id: String(b.id ?? r.referred_org_id ?? ""),
        name: str(b.name),
        city: str(b.city),
        phone: str(b.phone),
        deleted: !!b.deleted_at,
      },
    };
  });
}

export type AdminReferralSummary = {
  total: number;
  pending: number;
  earned: number;
  used: number;
  /** ₹ earned by referrers and not yet used: what LibraryPro still owes as discounts. */
  owedAmount: number;
  /** ₹ already given as discounts. */
  usedAmount: number;
  /** Libraries that referred at least one library. */
  referrers: number;
};

export function summarizeAdminReferrals(rows: readonly AdminReferralRow[]): AdminReferralSummary {
  const s: AdminReferralSummary = {
    total: 0,
    pending: 0,
    earned: 0,
    used: 0,
    owedAmount: 0,
    usedAmount: 0,
    referrers: 0,
  };
  const who = new Set<string>();
  for (const r of rows) {
    if (r.status === "void") continue;
    s.total += 1;
    who.add(r.referrer.id);
    if (r.status === "pending") s.pending += 1;
    if (r.status === "earned") {
      s.earned += 1;
      s.owedAmount += r.amount;
    }
    if (r.status === "used") {
      s.used += 1;
      s.usedAmount += r.amount;
    }
  }
  s.referrers = who.size;
  return s;
}

export type AdminReferralFilter = "all" | ReferralStatus;

/** Status chip + search over both library names, cities, the referral code and phone. */
export function filterAdminReferrals(
  rows: readonly AdminReferralRow[],
  status: AdminReferralFilter,
  search: string,
): AdminReferralRow[] {
  const q = search.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  return rows.filter((r) => {
    if (status !== "all" && r.status !== status) return false;
    if (!q) return true;
    const hay = [
      r.referrer.name,
      r.referrer.city,
      r.referrer.code,
      r.referred.name,
      r.referred.city,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (hay.includes(q)) return true;
    return digits.length >= 4 && (r.referred.phone ?? "").replace(/\D/g, "").includes(digits);
  });
}
