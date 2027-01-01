/**
 * Step 8.7a — the student app shell. Students can only use these screens (spec Step 8
 * "What students can do"); every one of them is filled in a later step and, like every
 * student action, starts with `assertStudentSession` on the Worker.
 *   seat       → Step 9  (seat map, book, pay, renew)
 *   checkin    → Step 10 (QR check-in / check-out)
 *   attendance → Step 10 / 11 (own attendance record)
 *   leave      → Step 11
 *   present    → Step 11 ("I was present" request)
 */
export const STUDENT_TABS = ["seat", "checkin", "attendance", "leave", "present"] as const;
export type StudentTab = (typeof STUDENT_TABS)[number];

export const DEFAULT_STUDENT_TAB: StudentTab = "seat";

const SS_KEY = "lp-student-tab";

export function isStudentTab(v: unknown): v is StudentTab {
  return typeof v === "string" && (STUDENT_TABS as readonly string[]).includes(v);
}

/** Unknown / old value → the default tab (never a screen students are not allowed to see). */
export function pickStudentTab(v: unknown): StudentTab {
  return isStudentTab(v) ? v : DEFAULT_STUDENT_TAB;
}

/** Last open tab, only for this browser tab (sessionStorage; nothing sent anywhere). */
export function loadStudentTab(): StudentTab {
  try {
    return pickStudentTab(sessionStorage.getItem(SS_KEY));
  } catch {
    return DEFAULT_STUDENT_TAB;
  }
}

export function saveStudentTab(tab: StudentTab) {
  try {
    sessionStorage.setItem(SS_KEY, tab);
  } catch {
    /* private mode: start on the default tab next time */
  }
}

export function clearStudentTab() {
  try {
    sessionStorage.removeItem(SS_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Step 8.7b — library suspended / plan expired: only the student's own attendance stays
 * open (spec: "see their own attendance record at any time"); every action tab is off.
 */
export const TABS_WHEN_CLOSED: readonly StudentTab[] = ["attendance"];

export function tabOpen(tab: StudentTab, closed: boolean): boolean {
  return !closed || TABS_WHEN_CLOSED.includes(tab);
}

/** The tab to show: the chosen one if open, else attendance. */
export function visibleTab(tab: StudentTab, closed: boolean): StudentTab {
  return tabOpen(tab, closed) ? tab : "attendance";
}
