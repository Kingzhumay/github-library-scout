import { z } from "zod";
import { normalizePhone } from "@/lib/student-helpers";

/**
 * Step 8.2a — pure helpers for student login (phone + 6-digit PIN, always via the Worker).
 * Safe to import anywhere: no secrets here, keys are passed in by the server function.
 */

export const PIN_RE = /^\d{6}$/;
export const isValidPin = (pin: string) => PIN_RE.test(pin);

/**
 * Step 8.3 — PIN lock gets longer each time (like a phone lock).
 * 5th wrong PIN → 5 min, 6th → 15 min, 7th → 30 min, 8th and later → 1 hour each.
 * The count is kept server-side (`student_logins.pin_fail_count`) and only goes back
 * to 0 on a right PIN or an owner PIN reset, so waiting out a lock never resets it.
 */
export const PIN_MAX_TRIES = 5;
const MIN = 60 * 1000;
export const PIN_LOCK_STEPS_MS = [5 * MIN, 15 * MIN, 30 * MIN, 60 * MIN] as const;
/** First lock length (kept for older imports). */
export const PIN_LOCK_MS = PIN_LOCK_STEPS_MS[0];
/** Database check allows 0–1000; stop counting there (the lock stays 1 hour). */
export const PIN_FAIL_COUNT_MAX = 1000;

/** Lock length after the given total wrong-PIN count (0 = no lock yet). */
export function pinLockMs(failCount: number): number {
  if (failCount < PIN_MAX_TRIES) return 0;
  const step = Math.min(failCount - PIN_MAX_TRIES, PIN_LOCK_STEPS_MS.length - 1);
  return PIN_LOCK_STEPS_MS[step]!;
}

/** Each student login is its own Supabase user; the email is never shown or typed. */
export const studentAuthEmail = (studentId: string) => `st-${studentId}@students.librarypro.app`;

const phoneField = z
  .string()
  .transform((v) => normalizePhone(v))
  .refine((v): v is string => typeof v === "string" && v.length === 10, "phone");

/** 8.4b — the phone's random device key (32 random bytes, base64url). Never stored on the server. */
export const DEVICE_KEY_RE = /^[A-Za-z0-9_-]{43}$/;

export const studentLoginInput = z.object({
  phone: phoneField,
  pin: z.string().regex(PIN_RE),
  studentId: z.string().uuid().optional(),
  deviceKey: z.string().regex(DEVICE_KEY_RE),
});

export const setStudentPinInput = z.object({
  accessToken: z.string().min(1),
  studentId: z.string().uuid(),
  /** Empty → the server makes a random PIN. */
  pin: z.string().regex(PIN_RE).optional(),
});

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(message)));
}

/** Supabase password = HMAC(STUDENT_PIN_PEPPER, student_id + PIN). 64 hex chars (< 72-byte bcrypt limit). */
export const studentAuthPassword = (pepper: string, studentId: string, pin: string) =>
  hmacHex(pepper, `${studentId}:${pin}`);

/** student_logins.pin_check = HMAC(STUDENT_PIN_CHECK_KEY, student_id + PIN). */
export const studentPinCheck = (checkKey: string, studentId: string, pin: string) =>
  hmacHex(checkKey, `pin:${studentId}:${pin}`);

/** Constant-time compare for equal-length hex strings. */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Random 6-digit PIN, not all-same digits and not a straight run (123456 / 654321). */
export function generatePin(rand: () => number = secureRandom): string {
  for (;;) {
    const pin = String(Math.floor(rand() * 1_000_000)).padStart(6, "0");
    if (!isWeakPin(pin)) return pin;
  }
}

export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1{5}$/.test(pin)) return true;
  return "0123456789".includes(pin) || "9876543210".includes(pin);
}

function secureRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0]! / 2 ** 32;
}

export type LoginCandidate = {
  studentId: string;
  name: string;
  library: string;
  pinOk: boolean;
  failCount: number;
  lockedUntil: string | null;
};

export type LoginDecision =
  | { kind: "none" }
  | { kind: "locked"; until: string }
  | { kind: "choose"; options: { studentId: string; name: string; library: string }[] }
  | { kind: "ok"; studentId: string };

/**
 * Who is logging in. Names are only revealed for students whose PIN matched,
 * so typing someone's phone number alone never shows a name.
 */
export function decideLogin(cands: LoginCandidate[], now: number, chosen?: string): LoginDecision {
  const isLocked = (c: LoginCandidate) => !!c.lockedUntil && Date.parse(c.lockedUntil) > now;
  const open = cands.filter((c) => !isLocked(c));
  const ok = open.filter((c) => c.pinOk);
  if (ok.length === 0) {
    const locks = cands.filter(isLocked).map((c) => c.lockedUntil!);
    if (open.length === 0 && locks.length > 0) return { kind: "locked", until: locks.sort()[0]! };
    return { kind: "none" };
  }
  if (chosen) {
    const hit = ok.find((c) => c.studentId === chosen);
    return hit ? { kind: "ok", studentId: hit.studentId } : { kind: "none" };
  }
  if (ok.length === 1) return { kind: "ok", studentId: ok[0]!.studentId };
  return {
    kind: "choose",
    options: ok.map(({ studentId, name, library }) => ({ studentId, name, library })),
  };
}

/** New fail count + lock end after a wrong PIN (8.3: 5 → 15 → 30 → 60 min). */
export function afterWrongPin(
  failCount: number,
  now: number,
): { failCount: number; lockedUntil: string | null } {
  const safe = Number.isFinite(failCount) && failCount > 0 ? Math.floor(failCount) : 0;
  const next = Math.min(safe + 1, PIN_FAIL_COUNT_MAX);
  const ms = pinLockMs(next);
  return { failCount: next, lockedUntil: ms > 0 ? new Date(now + ms).toISOString() : null };
}

/**
 * After a wrong PIN: if every login of this phone is now locked, the earliest lock end
 * (so the screen starts the countdown at once instead of after one more try).
 */
export function lockAfterWrong(
  cands: { lockedUntil: string | null }[],
  now: number,
): string | null {
  const locks = cands.map((c) => c.lockedUntil);
  if (locks.length === 0 || locks.some((l) => !l || Date.parse(l) <= now)) return null;
  return (locks as string[]).sort()[0]!;
}

/* ------------------------------------------------------------------ */
/* Step 8.4b — one student, one phone (family phone allowed).          */
/* ------------------------------------------------------------------ */

/** Self move to a new phone: once per 30 days. A second move inside 30 days → owner "Reset phone". */
export const PHONE_MOVE_GAP_MS = 30 * 24 * 60 * 60 * 1000;

/** Worker saves only this: SHA-256 hex of the device key (64 chars, matches the 8.4a check). */
export async function deviceHash(deviceKey: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(deviceKey));
  return hex(buf);
}

export type PhoneStep =
  /** Already this phone. */
  | { kind: "same" }
  /** No phone yet (first login, or after the owner's Reset phone) → bind, no move counted. */
  | { kind: "bind" }
  /** Another phone was bound → move here, old phone logged out. */
  | { kind: "move" }
  /** Moved already within 30 days → only the owner can reset. `nextAt` = when a self move works again. */
  | { kind: "needOwner"; nextAt: string };

export function decidePhone(
  o: { storedHash: string | null; newHash: string; movedAt: string | null },
  now: number,
): PhoneStep {
  if (!o.storedHash) return { kind: "bind" };
  if (sameHex(o.storedHash, o.newHash)) return { kind: "same" };
  const last = o.movedAt ? Date.parse(o.movedAt) : NaN;
  if (Number.isFinite(last) && now - last < PHONE_MOVE_GAP_MS)
    return { kind: "needOwner", nextAt: new Date(last + PHONE_MOVE_GAP_MS).toISOString() };
  return { kind: "move" };
}

/** `LP_PHONE_FULL: this phone already has 2 student(s) …` (8.4a trigger) → 2; not that error → null. */
export function phoneFullCount(message: string | null | undefined): number | null {
  const m = /LP_PHONE_FULL\D*(\d+)/.exec(message ?? "");
  if (m) return Number(m[1]);
  return (message ?? "").includes("LP_PHONE_FULL") ? 0 : null;
}

// ---------------------------------------------------------------------------
// Step 8.4c — owner "Reset phone"

export const resetStudentPhoneInput = z.object({
  accessToken: z.string().min(1),
  studentId: z.string().uuid(),
});

/**
 * Owner / staff taps "Reset phone": the phone is unbound (next login = fresh bind, not
 * counted as the student's own 30-day move), "Phone changed on" = now, and
 * session_version +1 so every old login of this student stops at once.
 * `phone_moved_at` is kept: a reset is not the student's own move.
 */
export function resetPhonePatch(sessionVersion: unknown, now: number) {
  const v = Number(sessionVersion);
  return {
    device_hash: null,
    phone_changed_at: new Date(now).toISOString(),
    session_version: (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0) + 1,
  };
}

// ---------------------------------------------------------------------------
// Step 8.5a — instant logout (session_version check on every student Worker action)

/**
 * Proof of "this login was made at session_version N", given to the phone at login and
 * sent back with every student action. HMAC with the Worker secret, so it cannot be
 * guessed or moved up by hand: after a PIN reset / Reset phone / phone move the version
 * goes up and the old tag stops matching at once, even if the Supabase token still works.
 */
export const studentSessionTag = (checkKey: string, studentId: string, version: unknown) => {
  const v = Number(version);
  return hmacHex(checkKey, `sv:${studentId}:${Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0}`);
};

export const SESSION_TAG_RE = /^[0-9a-f]{64}$/;

/** Base input of every student action: the login token, its session tag, this phone's key. */
export const studentActionInput = z.object({
  accessToken: z.string().min(1),
  sessionTag: z.string().regex(SESSION_TAG_RE),
  deviceKey: z.string().regex(DEVICE_KEY_RE),
});

export type SessionRow = {
  /** student deleted (recycle bin) or library gone */
  gone: boolean;
  tagOk: boolean;
  storedHash: string | null;
  hash: string;
};

/**
 * Login still valid? Only when the tag matches the current session_version AND this is
 * still the student's bound phone (Reset phone → no phone → ended; moved → other phone).
 */
export function sessionStillValid(r: SessionRow): boolean {
  return !r.gone && r.tagOk && !!r.storedHash && sameHex(r.storedHash, r.hash);
}

/* ------------------------------------------------------------------ */
/* Step 8.7b — library suspended / plan expired: what the student app shows. */
/* ------------------------------------------------------------------ */

/** live = normal; suspended = Super Admin stopped the library; expired = library plan ran out. */
export type LibraryState = "live" | "suspended" | "expired";

/**
 * Same rule as SQL `org_writable()` (suspended, or no / past plan_expiry = locked).
 * Suspended wins over expired (it is the clearer message). `today` = IST yyyy-mm-dd.
 * 8.8b: a suspended library where Super Admin kept "Student app" on (`suspend_keep_on`
 * has `student_app`) stays live for students, but only while its plan is active.
 */
export function libraryState(
  org:
    | { suspended?: boolean | null; plan_expiry?: string | null; suspend_keep_on?: unknown }
    | null
    | undefined,
  today: string,
): LibraryState {
  if (!org) return "suspended";
  const planOk = !!org.plan_expiry && org.plan_expiry >= today;
  const appKeptOn =
    Array.isArray(org.suspend_keep_on) && org.suspend_keep_on.includes("student_app");
  if (org.suspended && !(planOk && appKeptOn)) return "suspended";
  if (!planOk) return "expired";
  return "live";
}

/**
 * Step 9–11 student actions (booking, check-in / out, leave, "I was present") call this
 * after assertStudentSession: a closed library takes no new student actions.
 * Reading their own attendance stays allowed (spec: "at any time").
 */
export function assertLibraryLive(state: LibraryState) {
  if (state !== "live") throw new Error("LP_LIBRARY_CLOSED");
}

/* ------------------------------------------------------------------ */
/* Step 8.5b — "PIN at every check-in" (library setting, default on).  */
/* ------------------------------------------------------------------ */

/** PIN sent with a check-in / check-out (only needed when the library setting is on). */
export const checkinPinInput = z.string().regex(PIN_RE).optional();

export type CheckinPinState = {
  /** library setting branches.pin_every_checkin (missing column = on) */
  required: boolean;
  /** a 6-digit PIN came with the request */
  hasPin: boolean;
  /** that PIN matched student_logins.pin_check */
  pinOk: boolean;
  failCount: number;
  lockedUntil: string | null;
};

export type CheckinPinDecision =
  | { kind: "skip" }
  | { kind: "ok"; clear: boolean }
  | { kind: "needPin" }
  | { kind: "locked"; until: string }
  | { kind: "wrong"; failCount: number; lockedUntil: string | null };

/**
 * Check-in PIN rule. Setting off → skip. Locked → locked (the PIN is not even tried, nothing
 * counted). No PIN → needPin (not counted). Right PIN → ok (clear the count if any). Wrong PIN →
 * the same 5-try count and 5 → 15 → 30 → 60 min lock as the login screen (8.3).
 */
export function decideCheckinPin(s: CheckinPinState, now: number): CheckinPinDecision {
  if (!s.required) return { kind: "skip" };
  if (s.lockedUntil && Date.parse(s.lockedUntil) > now) {
    return { kind: "locked", until: s.lockedUntil };
  }
  if (!s.hasPin) return { kind: "needPin" };
  if (s.pinOk) return { kind: "ok", clear: s.failCount > 0 || !!s.lockedUntil };
  return { kind: "wrong", ...afterWrongPin(s.failCount, now) };
}
