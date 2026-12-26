import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Step 14A — manual backup. One tap downloads a JSON file with the library's data
 * (owner) or the whole platform (Super Admin). Read with the signed-in user's own
 * Supabase session, so RLS decides what is included. Student photos (R2) are not
 * inside the file; only their storage paths are.
 */
export const BACKUP_FORMAT = "librarypro-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_PAGE_SIZE = 1000;

export type BackupScope =
  { kind: "org"; orgId: string; orgName?: string | null } | { kind: "platform" };

/** How a table is filtered for a library backup. */
type Filter = "self" | "org" | "branch" | "booking" | "platform-only";

export type TableSpec = { name: string; filter: Filter; order: string; orgColumn?: string };

/** Order matters: parents before children, so a later import can restore in this order. */
export const BACKUP_TABLES: TableSpec[] = [
  { name: "plans", filter: "platform-only", order: "id" },
  { name: "organizations", filter: "self", order: "id" },
  { name: "branches", filter: "org", order: "id" },
  { name: "shifts", filter: "branch", order: "id" },
  { name: "seats", filter: "branch", order: "id" },
  { name: "fee_plans", filter: "branch", order: "id" },
  { name: "students", filter: "branch", order: "id" },
  { name: "bookings", filter: "branch", order: "id" },
  { name: "booking_freezes", filter: "booking", order: "id" },
  { name: "payments", filter: "branch", order: "id" },
  { name: "refunds", filter: "branch", order: "id" },
  { name: "invoice_counters", filter: "branch", order: "branch_id" },
  { name: "expenses", filter: "branch", order: "id" },
  { name: "waitlist", filter: "branch", order: "id" },
  { name: "staff_permissions", filter: "org", order: "user_id" },
  { name: "plan_history", filter: "org", order: "id" },
  { name: "payment_requests", filter: "org", order: "id" },
  { name: "referral_rewards", filter: "org", order: "id", orgColumn: "referrer_org_id" },
  { name: "offers", filter: "platform-only", order: "id" },
  { name: "announcements", filter: "platform-only", order: "id" },
  { name: "platform_settings", filter: "platform-only", order: "key" },
  { name: "platform_expenses", filter: "platform-only", order: "id" },
];

export type BackupFile = {
  format: typeof BACKUP_FORMAT;
  version: number;
  created_at: string;
  app_version: string;
  scope: { kind: BackupScope["kind"]; org_id: string | null; org_name: string | null };
  counts: Record<string, number>;
  skipped: string[];
  tables: Record<string, unknown[]>;
};

type PgErr = { code?: string; message?: string } | null | undefined;

/** Table not created yet (migration not run) or not readable for this user. */
export function isMissingTable(err: PgErr): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205" || err.code === "42501") return true;
  return /does not exist|could not find the table/i.test(err.message ?? "");
}

export function tablesFor(scope: BackupScope): TableSpec[] {
  return scope.kind === "platform"
    ? BACKUP_TABLES
    : BACKUP_TABLES.filter((t) => t.filter !== "platform-only");
}

/** Reads every page of `fetchPage(from, to)` until a short page comes back. */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PgErr }>,
  pageSize = BACKUP_PAGE_SIZE,
): Promise<{ rows: T[]; error: PgErr }> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) return { rows, error };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return { rows, error: null };
  }
}

export function slug(text: string | null | undefined): string {
  const s = (text ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s || "library";
}

/** Date in India time as YYYY-MM-DD. */
export function istDay(d: Date): string {
  return new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

export function backupFileName(scope: BackupScope, at: Date): string {
  const who = scope.kind === "platform" ? "all-libraries" : slug(scope.orgName);
  return `librarypro-backup-${who}-${istDay(at)}.json`;
}

export function makeBackupFile(
  scope: BackupScope,
  tables: Record<string, unknown[]>,
  skipped: string[],
  at: Date,
  appVersion: string,
): BackupFile {
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(tables)) counts[k] = v.length;
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    created_at: at.toISOString(),
    app_version: appVersion,
    scope: {
      kind: scope.kind,
      org_id: scope.kind === "org" ? scope.orgId : null,
      org_name: scope.kind === "org" ? (scope.orgName ?? null) : null,
    },
    counts,
    skipped,
    tables,
  };
}

export function totalRows(file: Pick<BackupFile, "counts">): number {
  return Object.values(file.counts).reduce((a, b) => a + b, 0);
}

/** Checks a parsed file is a LibraryPro backup this app version can read (used by import). */
export function isBackupFile(x: unknown): x is BackupFile {
  if (!x || typeof x !== "object") return false;
  const o = x as Partial<BackupFile>;
  return (
    o.format === BACKUP_FORMAT &&
    typeof o.version === "number" &&
    o.version <= BACKUP_VERSION &&
    !!o.tables &&
    typeof o.tables === "object"
  );
}

/** Reads all tables for the scope. Missing tables (migration not run) are listed in `skipped`. */
export async function collectBackup(
  supabase: SupabaseClient,
  scope: BackupScope,
  onProgress?: (done: number, total: number, table: string) => void,
): Promise<{ tables: Record<string, unknown[]>; skipped: string[] }> {
  const specs = tablesFor(scope);
  const tables: Record<string, unknown[]> = {};
  const skipped: string[] = [];
  let branchIds: string[] = [];
  let bookingIds: string[] = [];

  for (const [i, spec] of specs.entries()) {
    onProgress?.(i, specs.length, spec.name);
    if (scope.kind === "org" && spec.filter === "branch" && branchIds.length === 0) {
      tables[spec.name] = [];
      continue;
    }
    if (scope.kind === "org" && spec.filter === "booking") {
      // Freezes have no branch column; read them in chunks of booking ids.
      const rows: unknown[] = [];
      let failed: PgErr = null;
      for (let c = 0; c < bookingIds.length && !failed; c += 200) {
        const ids = bookingIds.slice(c, c + 200);
        const res = await fetchAllPages((from, to) =>
          supabase
            .from(spec.name)
            .select("*")
            .in("booking_id", ids)
            .order(spec.order)
            .range(from, to),
        );
        if (res.error) failed = res.error;
        rows.push(...res.rows);
      }
      if (failed) {
        if (!isMissingTable(failed)) throw failed;
        skipped.push(spec.name);
        continue;
      }
      tables[spec.name] = rows;
      continue;
    }
    const res = await fetchAllPages((from, to) => {
      let q = supabase.from(spec.name).select("*");
      if (scope.kind === "org") {
        if (spec.filter === "self") q = q.eq("id", scope.orgId);
        else if (spec.filter === "org") q = q.eq(spec.orgColumn ?? "org_id", scope.orgId);
        else if (spec.filter === "branch") q = q.in("branch_id", branchIds);
      }
      return q.order(spec.order).range(from, to);
    });
    if (res.error) {
      if (!isMissingTable(res.error)) throw res.error;
      skipped.push(spec.name);
      continue;
    }
    tables[spec.name] = res.rows;
    if (spec.name === "branches") branchIds = res.rows.map((r) => (r as { id: string }).id);
    if (spec.name === "bookings") bookingIds = res.rows.map((r) => (r as { id: string }).id);
  }
  onProgress?.(specs.length, specs.length, "");
  return { tables, skipped };
}

/* Last backup time, kept on this phone (Step 14B reminders read it too). */
const LAST_KEY = "lp:last-backup:";

export function lastBackupKey(scope: BackupScope): string {
  return LAST_KEY + (scope.kind === "platform" ? "platform" : scope.orgId);
}

export function getLastBackup(scope: BackupScope): Date | null {
  if (typeof window === "undefined") return null;
  const v = window.localStorage.getItem(lastBackupKey(scope));
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** Fired on window after a backup is saved, so the recycle-bin reminder can hide. */
export const BACKUP_SAVED_EVENT = "lp:backup-saved";

export function setLastBackup(scope: BackupScope, at: Date): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(lastBackupKey(scope), at.toISOString());
  window.dispatchEvent(new Event(BACKUP_SAVED_EVENT));
}

/** Whole India-time days between two moments (0 = same day). */
export function daysBetweenIST(a: Date, b: Date): number {
  const d = (x: Date) => Date.parse(istDay(x) + "T00:00:00Z");
  return Math.round((d(b) - d(a)) / 86400000);
}

export function downloadJson(file: BackupFile, name: string): void {
  const blob = new Blob([JSON.stringify(file)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
