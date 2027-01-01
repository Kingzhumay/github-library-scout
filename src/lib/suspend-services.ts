/**
 * Step 8.8a — services Super Admin can keep ON while a library is suspended.
 * Same list and rule as SQL `org_service_on()` (migration 20270101140000_suspend_services.sql).
 * Empty list = suspend turns everything off (the old behaviour).
 * Plan expiry and library delete still lock everything, whatever is kept on.
 */
export const SUSPEND_SERVICES = [
  "students",
  "fees",
  "setup",
  "expenses",
  "announcements",
  "student_app",
] as const;

export type SuspendService = (typeof SUSPEND_SERVICES)[number];

export function isSuspendService(v: unknown): v is SuspendService {
  return typeof v === "string" && (SUSPEND_SERVICES as readonly string[]).includes(v);
}

/** Clean a raw DB value: only known services, no repeats, fixed order. */
export function normalizeKeepOn(raw: unknown): SuspendService[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set(raw.filter(isSuspendService));
  return SUSPEND_SERVICES.filter((s) => set.has(s));
}

export type ServiceOrg = {
  suspended: boolean;
  plan_expiry: string | null;
  deleted_at?: string | null;
  suspend_keep_on?: unknown;
};

/** JS copy of SQL org_service_on(): is this service usable today (IST date "YYYY-MM-DD")? */
export function serviceOn(
  org: ServiceOrg | null | undefined,
  service: SuspendService,
  todayIST: string,
): boolean {
  if (!org || org.deleted_at) return false;
  if (!org.plan_expiry || org.plan_expiry < todayIST) return false;
  if (!org.suspended) return true;
  return normalizeKeepOn(org.suspend_keep_on).includes(service);
}

export type ServiceMap = Record<SuspendService, boolean>;

/** Every service on / off for this library today (one call per screen render). */
export function serviceMap(org: ServiceOrg | null | undefined, todayIST: string): ServiceMap {
  return Object.fromEntries(
    SUSPEND_SERVICES.map((s) => [s, serviceOn(org, s, todayIST)]),
  ) as ServiceMap;
}

export const ALL_OFF: ServiceMap = Object.fromEntries(
  SUSPEND_SERVICES.map((s) => [s, false]),
) as ServiceMap;

/** Same sets (order ignored)? Used to disable Save when nothing changed. */
export function sameServices(a: readonly SuspendService[], b: readonly SuspendService[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}
