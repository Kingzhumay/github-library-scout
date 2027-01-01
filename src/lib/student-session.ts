import { SESSION_TAG_RE } from "@/lib/student-login-helpers";

/**
 * Step 8.5a — this phone's session tag (from `studentLogin`), sent with every student
 * Worker action. Not a secret on its own (useless without the login token and this
 * phone's device key); it just proves which session_version the login was made at.
 * Cleared on logout. Missing / old tag = the login has ended → log in again.
 */
const LS_KEY = "lp-student-session-tag";

export function saveSessionTag(tag: string) {
  try {
    if (SESSION_TAG_RE.test(tag)) localStorage.setItem(LS_KEY, tag);
  } catch {
    /* private mode: the next check asks to log in again */
  }
}

export function getSessionTag(): string | null {
  try {
    const v = localStorage.getItem(LS_KEY);
    return v && SESSION_TAG_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function clearSessionTag() {
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* ignore */
  }
}
