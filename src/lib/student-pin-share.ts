/** Step 8.2b — pure helpers for the student login screen and the owner's Set / Reset PIN. */

export const STUDENT_LOGIN_ERRORS = [
  "LP_BAD_LOGIN",
  "LP_NOT_CONFIGURED",
  "LP_UNAUTHORIZED",
  "LP_FORBIDDEN",
  "LP_NOT_FOUND",
  "LP_LOCKED",
  "LP_FAILED",
  "LP_SESSION_ENDED",
  "LP_BAD_PIN",
  "LP_PIN_NEEDED",
  "LP_RATE_LIMITED",
  "LP_LIBRARY_CLOSED",
] as const;
export type StudentLoginError = (typeof STUDENT_LOGIN_ERRORS)[number];

/** Server error → one of our codes (anything else = LP_FAILED). */
export function studentErrorCode(err: unknown): StudentLoginError {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return STUDENT_LOGIN_ERRORS.find((c) => msg.includes(c)) ?? "LP_FAILED";
}

/** Only digits, max `max` long (phone 10, PIN 6). */
export const digitsOnly = (v: string, max: number) => v.replace(/\D/g, "").slice(0, max);

/** "4:59" style left time until `untilIso`; "0:00" when passed. */
export function timeLeft(untilIso: string, now = Date.now()): string {
  const sec = Math.max(0, Math.ceil((Date.parse(untilIso) - now) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** WhatsApp text the owner sends: login link, phone, PIN. Never saved anywhere. */
export function pinShareText(o: {
  name: string;
  library: string;
  phone: string;
  pin: string;
  loginUrl: string;
}): string {
  return [
    `Namaste ${o.name}! ${o.library} ka student login:`,
    `Link: ${o.loginUrl}`,
    `Phone: ${o.phone}`,
    `PIN: ${o.pin}`,
    "Ye PIN kisi ko mat batana.",
  ].join("\n");
}
