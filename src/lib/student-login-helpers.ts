import { z } from "zod";
import { normalizePhone } from "@/lib/student-helpers";

/**
 * Step 8.2a — pure helpers for student login (phone + 6-digit PIN, always via the Worker).
 * Safe to import anywhere: no secrets here, keys are passed in by the server function.
 */

export const PIN_RE = /^\d{6}$/;
export const isValidPin = (pin: string) => PIN_RE.test(pin);

/** Basic lock until 8.3 adds the 5 → 15 → 30 → 60 min steps. */
export const PIN_MAX_TRIES = 5;
export const PIN_LOCK_MS = 5 * 60 * 1000;

/** Each student login is its own Supabase user; the email is never shown or typed. */
export const studentAuthEmail = (studentId: string) => `st-${studentId}@students.librarypro.app`;

const phoneField = z
  .string()
  .transform((v) => normalizePhone(v))
  .refine((v): v is string => typeof v === "string" && v.length === 10, "phone");

export const studentLoginInput = z.object({
  phone: phoneField,
  pin: z.string().regex(PIN_RE),
  studentId: z.string().uuid().optional(),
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
export function decideLogin(
  cands: LoginCandidate[],
  now: number,
  chosen?: string,
): LoginDecision {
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

/** New fail count + lock end after a wrong PIN (basic 5-try / 5-min lock; 8.3 escalates). */
export function afterWrongPin(failCount: number, now: number): { failCount: number; lockedUntil: string | null } {
  const next = failCount + 1;
  return {
    failCount: next,
    lockedUntil: next >= PIN_MAX_TRIES ? new Date(now + PIN_LOCK_MS).toISOString() : null,
  };
}
