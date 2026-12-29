import { addDays, todayIST } from "@/lib/admin-data";
import { isRevenue, type RevenueRow } from "@/lib/income-helpers";

/**
 * 27 Dec: Super Admin library insights. Pure helpers only (tested in
 * src/test/library-insights.test.ts). Everything is worked out on the phone from
 * data the app already loads, so the server does no extra work.
 */

/** Default "ending soon" window when the Super Admin hasn't chosen one (platform_settings.expiring_days). */
export const DEFAULT_EXPIRING_DAYS = 7;
export const EXPIRING_DAYS = DEFAULT_EXPIRING_DAYS;
export const MIN_EXPIRING_DAYS = 1;
export const MAX_EXPIRING_DAYS = 90;
/** Quick picks on the Super Admin Settings page. */
export const EXPIRING_DAY_PRESETS = [3, 7, 15] as const;

/** Saved text → whole days 1–90; missing / odd value → 7. */
export function parseExpiringDays(v: string | number | null | undefined): number {
  const s = typeof v === "number" ? String(v) : (v ?? "").trim();
  if (!/^\d+$/.test(s)) return DEFAULT_EXPIRING_DAYS;
  const n = Number(s);
  return n >= MIN_EXPIRING_DAYS && n <= MAX_EXPIRING_DAYS ? n : DEFAULT_EXPIRING_DAYS;
}
export const INACTIVE_DAYS = 15;

export type LibraryFilter = "all" | "expiring" | "inactive" | "followup";
export const LIBRARY_FILTERS: LibraryFilter[] = ["all", "expiring", "inactive", "followup"];

/** Whole days from `from` to `to` (YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

/** Last day of the "expiring soon" window: today + 7 → plans ending in the next 7 days. */
export function expiringUntil(today: string = todayIST(), days = EXPIRING_DAYS): string {
  return addDays(today, days);
}

/** Running plan that ends within `days` days (today counts). Suspended libraries are skipped. */
export function isExpiringSoon(
  org: { plan_expiry: string | null; suspended?: boolean | undefined },
  today: string = todayIST(),
  days = EXPIRING_DAYS,
): boolean {
  if (org.suspended || !org.plan_expiry) return false;
  return org.plan_expiry >= today && org.plan_expiry <= expiringUntil(today, days);
}

export type LibraryActivity = {
  org_id: string;
  created_at?: string;
  plan_expiry?: string | null;
  suspended?: boolean | undefined;
  last_student_at: string | null;
  last_payment_at: string | null;
};

/** Latest of the library's last new student and last fee entry (or when it was created). */
export function lastActivityAt(a: LibraryActivity | undefined, createdAt: string): string {
  return [a?.last_student_at, a?.last_payment_at, createdAt]
    .filter((x): x is string => !!x)
    .sort()
    .at(-1)!;
}

/**
 * No new student and no fee entry for `days` days. Only running plans count: an
 * expired library is already shown as expired, a brand-new one gets its first week.
 */
export function isInactive(
  org: { created_at: string; plan_expiry: string | null; suspended?: boolean | undefined },
  activity: LibraryActivity | undefined,
  now: Date = new Date(),
  days = INACTIVE_DAYS,
): boolean {
  if (org.suspended || !org.plan_expiry || org.plan_expiry < todayIST(now)) return false;
  return inactiveDays(org, activity, now) >= days;
}

/** Days since the last new student / fee entry, counted in IST calendar days. */
export function inactiveDays(
  org: { created_at: string },
  activity: LibraryActivity | undefined,
  now: Date = new Date(),
): number {
  const last = todayIST(new Date(lastActivityAt(activity, org.created_at)));
  return Math.max(0, daysBetween(last, todayIST(now)));
}

/** A follow-up note is due on or before today. */
export function isFollowUpDue(
  note: { follow_up_on: string | null } | undefined,
  today: string = todayIST(),
): boolean {
  return !!note?.follow_up_on && note.follow_up_on <= today;
}

export type RenewalVars = {
  owner: string;
  library: string;
  plan: string | null;
  expiry: string | null;
  expiryLabel: string;
  link: string;
};

type MsgLang = "en" | "hi" | "hinglish";

/** Ready WhatsApp text for the owner: renew before / after expiry, or the first payment. */
export function renewalMessage(v: RenewalVars, lang: string, today: string = todayIST()): string {
  const l: MsgLang = lang === "hi" ? "hi" : lang === "hinglish" ? "hinglish" : "en";
  const plan = v.plan ?? "LibraryPro";
  if (!v.expiry) {
    return {
      en: `Hello ${v.owner} ji 🙏\nWelcome to LibraryPro! Your library *${v.library}* is ready. Make your first payment to start using it:\n${v.link}\nCall or WhatsApp me if you need help.`,
      hi: `नमस्ते ${v.owner} जी 🙏\nLibraryPro में आपका स्वागत है! आपकी लाइब्रेरी *${v.library}* तैयार है। शुरू करने के लिए पहला पेमेंट करें:\n${v.link}\nकोई मदद चाहिए तो कॉल या WhatsApp करें।`,
      hinglish: `Namaste ${v.owner} ji 🙏\nLibraryPro me aapka swagat hai! Aapki library *${v.library}* ready hai. Shuru karne ke liye pehla payment karein:\n${v.link}\nKoi madad chahiye to call ya WhatsApp karein.`,
    }[l];
  }
  const left = daysBetween(today, v.expiry);
  if (left < 0) {
    return {
      en: `Hello ${v.owner} ji 🙏\nYour *${v.library}* ${plan} plan ended on ${v.expiryLabel}. The app is read-only now. Renew to start again:\n${v.link}`,
      hi: `नमस्ते ${v.owner} जी 🙏\nआपकी *${v.library}* का ${plan} प्लान ${v.expiryLabel} को खत्म हो गया। ऐप अभी सिर्फ देखने के लिए है। फिर से चालू करने के लिए रिन्यू करें:\n${v.link}`,
      hinglish: `Namaste ${v.owner} ji 🙏\nAapki *${v.library}* ka ${plan} plan ${v.expiryLabel} ko khatam ho gaya. App abhi sirf dekhne ke liye hai. Dobara chalu karne ke liye renew karein:\n${v.link}`,
    }[l];
  }
  const when = {
    en: left === 0 ? "today" : left === 1 ? "tomorrow" : `in ${left} days`,
    hi: left === 0 ? "आज" : left === 1 ? "कल" : `${left} दिन में`,
    hinglish: left === 0 ? "aaj" : left === 1 ? "kal" : `${left} din me`,
  }[l];
  return {
    en: `Hello ${v.owner} ji 🙏\nYour *${v.library}* ${plan} plan ends ${when} (${v.expiryLabel}). Renew now so your work doesn't stop:\n${v.link}`,
    hi: `नमस्ते ${v.owner} जी 🙏\nआपकी *${v.library}* का ${plan} प्लान ${when} (${v.expiryLabel}) खत्म हो रहा है। काम ना रुके, इसलिए अभी रिन्यू करें:\n${v.link}`,
    hinglish: `Namaste ${v.owner} ji 🙏\nAapki *${v.library}* ka ${plan} plan ${when} (${v.expiryLabel}) khatam ho raha hai. Kaam na ruke, isliye abhi renew karein:\n${v.link}`,
  }[l];
}

/** wa.me link to an Indian mobile number (10 digits get the 91 prefix). */
export function waTo(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  const to = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

export type Funnel = {
  /** Libraries that ever had a free or paid trial. */
  trials: number;
  /** …of those, how many later paid (a "paid" entry with real money). */
  trialsPaid: number;
  /** Libraries created in the last `days` days. */
  signups: number;
  /** …of those, how many have made any real payment. */
  signupsPaid: number;
};

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const funnelPercent = pct;

/** Trial → paid and new sign-up → paid, from plan_history rows already loaded for Analytics. */
export function conversionFunnel(
  history: Pick<RevenueRow, "org_id" | "type" | "mode" | "amount" | "created_at">[],
  orgs: { id: string; created_at?: string | null }[],
  now: Date = new Date(),
  days = 30,
): Funnel {
  const firstTrial = new Map<string, string>();
  const paidAt = new Map<string, string[]>();
  for (const r of history) {
    if (r.type === "free_trial" || r.type === "paid_trial") {
      const cur = firstTrial.get(r.org_id);
      if (!cur || r.created_at < cur) firstTrial.set(r.org_id, r.created_at);
    }
    if (r.type === "paid" && isRevenue(r) && Number(r.amount) > 0) {
      paidAt.set(r.org_id, [...(paidAt.get(r.org_id) ?? []), r.created_at]);
    }
  }
  const live = new Set(orgs.map((o) => o.id));
  let trials = 0;
  let trialsPaid = 0;
  for (const [org, at] of firstTrial) {
    if (!live.has(org)) continue;
    trials++;
    if ((paidAt.get(org) ?? []).some((p) => p >= at)) trialsPaid++;
  }
  const since = addDays(todayIST(now), -(days - 1));
  const recent = orgs.filter((o) => !!o.created_at && todayIST(new Date(o.created_at)) >= since);
  const anyPaid = new Set(
    history.filter((r) => isRevenue(r) && Number(r.amount) > 0).map((r) => r.org_id),
  );
  return {
    trials,
    trialsPaid,
    signups: recent.length,
    signupsPaid: recent.filter((o) => anyPaid.has(o.id)).length,
  };
}

/** One CSV cell: quotes when needed, and a leading ' stops Excel from running formulas. */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows → CSV text with a BOM so Excel opens Hindi / ₹ correctly. */
export function toCsv(header: string[], rows: unknown[][]): string {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Saves text as a file on this phone / computer. No server involved. */
export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** First and last day (YYYY-MM-DD) of the IST month that contains `today`. */
export function monthRange(today: string = todayIST()): { start: string; end: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, "0");
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, "0")}` };
}

export type RenewalOrg = {
  id: string;
  name: string;
  owner_name: string;
  phone: string;
  plan_expiry: string | null;
  plan: { name: string; price: number } | null;
};
export type ExpectedRow = RenewalOrg & { amount: number; source: "last" | "plan" };

/**
 * 27 Dec: "is mahine expected renewal ₹". Each library whose plan ends this month is
 * expected to pay what it paid last time; never paid → its plan's price.
 */
export function expectedRenewals(
  orgs: RenewalOrg[],
  lastPaid: Map<string, number>,
): { rows: ExpectedRow[]; total: number } {
  const rows = orgs
    .map((o): ExpectedRow => {
      const last = lastPaid.get(o.id);
      return last && last > 0
        ? { ...o, amount: last, source: "last" }
        : { ...o, amount: Number(o.plan?.price ?? 0), source: "plan" };
    })
    .sort((a, b) => (a.plan_expiry ?? "").localeCompare(b.plan_expiry ?? ""));
  return { rows, total: rows.reduce((s, r) => s + r.amount, 0) };
}

/** Previous IST month of `today`: its range and a key like "2026-11". */
export function lastMonth(today: string = todayIST()): { start: string; end: string; key: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const r = monthRange(`${py}-${String(pm).padStart(2, "0")}-01`);
  return { ...r, key: r.start.slice(0, 7) };
}

export type MonthReport = {
  collected: number;
  upi: number;
  cash: number;
  entries: number;
  expenses: number;
  joined: number;
  left: number;
};

/** 27 Dec: owner's monthly report numbers from raw rows (pure, tested). */
export function buildMonthReport(input: {
  payments: { amount: number; mode: string }[];
  expenses: { amount: number }[];
  joined: number;
  left: number;
}): MonthReport & { profit: number } {
  let upi = 0;
  let cash = 0;
  let collected = 0;
  for (const p of input.payments) {
    const a = Number(p.amount) || 0;
    collected += a;
    if (p.mode === "upi") upi += a;
    else if (p.mode === "cash") cash += a;
  }
  const expenses = input.expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  return {
    collected,
    upi,
    cash,
    entries: input.payments.length,
    expenses,
    joined: input.joined,
    left: input.left,
    profit: collected - expenses,
  };
}
