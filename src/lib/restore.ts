import type { SupabaseClient } from "@supabase/supabase-js";
import { isBackupFile, isMissingTable, type BackupFile } from "@/lib/backup";

/**
 * Step 14C — restore from a backup file. The user picks "items" (groups of tables)
 * or Select all. Only rows that are MISSING in the app are added back; rows that are
 * still there are never changed. Writes use the signed-in user's own Supabase
 * session, so RLS decides what may be written (owner: own library only).
 */

export type RestoreGroupKey =
  | "plans"
  | "offers"
  | "announcements"
  | "settings"
  | "libraries"
  | "income"
  | "payreqs"
  | "referrals"
  | "setup"
  | "students"
  | "bookings"
  | "payments"
  | "expenses"
  | "waitlist"
  | "adminExpenses";

export type RestoreGroup = {
  key: RestoreGroupKey;
  tables: string[];
  /** Groups whose rows must exist first (auto-selected when this one is). */
  needs: RestoreGroupKey[];
  /** Only the Super Admin may restore these. */
  adminOnly?: boolean;
};

/** Display order. Super Admin groups first (they are parents of library data). */
export const RESTORE_GROUPS: RestoreGroup[] = [
  { key: "plans", tables: ["plans"], needs: [], adminOnly: true },
  { key: "offers", tables: ["offers"], needs: [], adminOnly: true },
  { key: "announcements", tables: ["announcements"], needs: [], adminOnly: true },
  { key: "settings", tables: ["platform_settings"], needs: [], adminOnly: true },
  { key: "adminExpenses", tables: ["platform_expenses"], needs: [], adminOnly: true },
  { key: "libraries", tables: ["organizations"], needs: ["plans"], adminOnly: true },
  { key: "income", tables: ["plan_history"], needs: ["libraries"], adminOnly: true },
  {
    key: "payreqs",
    tables: ["payment_requests"],
    needs: ["libraries", "plans", "offers"],
    adminOnly: true,
  },
  {
    key: "referrals",
    tables: ["referral_rewards"],
    needs: ["libraries", "payreqs"],
    adminOnly: true,
  },
  { key: "setup", tables: ["branches", "shifts", "seats", "fee_plans"], needs: ["libraries"] },
  { key: "students", tables: ["students"], needs: ["setup"] },
  { key: "bookings", tables: ["bookings", "booking_freezes"], needs: ["students", "setup"] },
  { key: "payments", tables: ["payments", "refunds"], needs: ["bookings", "students"] },
  { key: "expenses", tables: ["expenses"], needs: ["setup"] },
  { key: "waitlist", tables: ["waitlist"], needs: ["setup"] },
];

/**
 * Write order: parents before children. invoice_counters (kept by the payment
 * trigger) and staff_permissions (need the staff's login) are not restored.
 */
export const RESTORE_ORDER = [
  "plans",
  "offers",
  "announcements",
  "platform_settings",
  "organizations",
  "branches",
  "shifts",
  "seats",
  "fee_plans",
  "students",
  "bookings",
  "booking_freezes",
  "payments",
  "refunds",
  "expenses",
  "waitlist",
  // payment_requests first: plan_history.request_id points at it (28 Dec migration).
  "payment_requests",
  "plan_history",
  "referral_rewards",
  "platform_expenses",
] as const;

export const RESTORE_CHUNK = 100;
const ID_CHUNK = 200;

export function pkOf(table: string): string {
  return table === "platform_settings" ? "key" : "id";
}

export type AvailableGroup = { key: RestoreGroupKey; count: number };

/** Groups this user may restore that have at least one row in the file. */
export function availableGroups(file: BackupFile, isAdmin: boolean): AvailableGroup[] {
  return RESTORE_GROUPS.filter((g) => isAdmin || !g.adminOnly)
    .map((g) => ({
      key: g.key,
      count: g.tables.reduce(
        (n, t) => n + (Array.isArray(file.tables[t]) ? file.tables[t].length : 0),
        0,
      ),
    }))
    .filter((g) => g.count > 0);
}

function group(key: RestoreGroupKey): RestoreGroup {
  return RESTORE_GROUPS.find((g) => g.key === key)!;
}

/** Selected groups plus everything they need (only needs that are available). */
export function withNeeds(
  selected: Iterable<RestoreGroupKey>,
  available: Iterable<RestoreGroupKey>,
): Set<RestoreGroupKey> {
  const avail = new Set(available);
  const out = new Set<RestoreGroupKey>();
  const add = (k: RestoreGroupKey) => {
    if (!avail.has(k) || out.has(k)) return;
    out.add(k);
    group(k).needs.forEach(add);
  };
  for (const k of selected) add(k);
  return out;
}

/** Other selected groups that need `key` (so it can't be unticked alone). */
export function neededBy(key: RestoreGroupKey, selected: Set<RestoreGroupKey>): RestoreGroupKey[] {
  return [...selected].filter((k) => k !== key && withNeeds([k], selected).has(key));
}

export type FileProblem = "invalid" | "otherLibrary" | "platformFile" | "empty";

/** Can this user restore this file here? Owner: only a backup of their own library. */
export function fileProblem(
  file: unknown,
  ctx: { isAdmin: boolean; orgId?: string | null | undefined },
): FileProblem | null {
  if (!isBackupFile(file)) return "invalid";
  if (!ctx.isAdmin) {
    if (file.scope?.kind !== "org") return "platformFile";
    if (!ctx.orgId || file.scope.org_id !== ctx.orgId) return "otherLibrary";
  }
  if (availableGroups(file, ctx.isAdmin).length === 0) return "empty";
  return null;
}

export function tablesToRestore(groups: Set<RestoreGroupKey>): string[] {
  const wanted = new Set(RESTORE_GROUPS.filter((g) => groups.has(g.key)).flatMap((g) => g.tables));
  return RESTORE_ORDER.filter((t) => wanted.has(t));
}

type Row = Record<string, unknown>;

/**
 * Changes a backup row before it is added back:
 * - branches: branch_no is made by the database.
 * - students: the photo link is kept. If the photo file is still in R2 (e.g. the database
 *   was lost but R2 was not) it shows again; if it was deleted with the student, the app
 *   shows the initials instead (StudentAvatar falls back). A
 *   student who was in the recycle bin comes back to the bin with a fresh 30 days
 *   (otherwise the auto-purge would delete them again at once).
 * - payments: keep the original receipt number; the database only gives a new one
 *   when that number is already taken (or the 27 Dec migration is not run yet).
 * - organizations: referred_by kept only when referrals are restored too.
 */
export function prepareRow(
  table: string,
  row: Row,
  opts: { now: Date; keepReferral: boolean; keepRequestLink?: boolean },
): Row {
  const r: Row = { ...row };
  if (table === "branches") delete r["branch_no"];
  // Income entry → payment request link only when the requests are restored too.
  if (table === "plan_history" && !opts.keepRequestLink && "request_id" in r)
    r["request_id"] = null;
  if (table === "students") {
    if (r["deleted_at"]) r["deleted_at"] = opts.now.toISOString();
  }
  if (table === "organizations" && !opts.keepReferral) {
    r["referred_by"] = null;
    delete r["referred_at"];
  }
  return r;
}

/** Referrers before the libraries they referred (both inside the file). */
export function sortOrgs(rows: Row[]): Row[] {
  const byId = new Map(rows.map((r) => [r["id"] as string, r]));
  const out: Row[] = [];
  const seen = new Set<string>();
  const visit = (r: Row, depth = 0) => {
    const id = r["id"] as string;
    if (seen.has(id)) return;
    seen.add(id);
    const ref = r["referred_by"] as string | null | undefined;
    if (ref && byId.has(ref) && depth < 50) visit(byId.get(ref)!, depth + 1);
    out.push(r);
  };
  rows.forEach((r) => visit(r));
  return out;
}

export type FailKind = "exists" | "limit" | "clash" | "parent" | "locked" | "other";

type PgErr = { code?: string; message?: string; details?: string } | null | undefined;

export function classifyError(err: PgErr): FailKind {
  const msg = `${err?.message ?? ""} ${err?.details ?? ""}`;
  if (err?.code === "23505" || /duplicate key/i.test(msg)) return "exists";
  if (/LP_LIMIT_|LP_NO_PLAN/.test(msg)) return "limit";
  if (/LP_SEAT_OVERLAP|LP_GENERAL_FULL|LP_BOOKING_BRANCH/.test(msg)) return "clash";
  if (err?.code === "23503" || /foreign key/i.test(msg)) return "parent";
  if (err?.code === "42501" || /row-level security|LP_NOT_ALLOWED/i.test(msg)) return "locked";
  return "other";
}

/** Column named by "column not found" errors (backup newer than this database). */
export function missingColumnName(err: PgErr): string | null {
  if (!err || (err.code !== "PGRST204" && err.code !== "42703")) return null;
  const m =
    /'([^']+)' column/.exec(err.message ?? "") ??
    /column "?([a-z0-9_]+)"?/i.exec(err.message ?? "");
  return m?.[1] ?? null;
}

export type TableResult = {
  table: string;
  inFile: number;
  added: number;
  existing: number;
  failed: number;
  reasons: Partial<Record<FailKind, number>>;
  /** Table isn't in this database yet (migration not run). */
  missingInDb?: boolean;
};

export type RestoreResult = {
  tables: TableResult[];
  /** Libraries added back: their owner/staff logins are not in the backup. */
  librariesAdded: number;
  /** Payments added back get a new receipt number. */
  paymentsRenumbered: number;
  /** Students added back into the recycle bin (fresh 30 days). */
  studentsToBin: number;
};

type Client = Pick<SupabaseClient, "from">;

async function existingKeys(
  sb: Client,
  table: string,
  pk: string,
  keys: unknown[],
): Promise<{ set: Set<unknown>; error: PgErr }> {
  const set = new Set<unknown>();
  for (let i = 0; i < keys.length; i += ID_CHUNK) {
    const chunk = keys.slice(i, i + ID_CHUNK);
    const { data, error } = await sb.from(table).select(pk).in(pk, chunk);
    if (error) return { set, error };
    for (const r of (data ?? []) as unknown as Row[]) set.add(r[pk]);
  }
  return { set, error: null };
}

/**
 * Adds rows in chunks. A failed chunk is retried row by row so one bad row
 * doesn't stop the rest. A column this database doesn't have yet is dropped.
 */
/** Restored payments whose receipt number the database had to change. */
async function countRenumbered(sb: Client, inserted: Row[]): Promise<number> {
  const want = new Map(inserted.map((r) => [String(r["id"]), r["invoice_no"] ?? null]));
  const ids = [...want.keys()];
  let changed = 0;
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const { data, error } = await sb
      .from("payments")
      .select("id, invoice_no")
      .in("id", ids.slice(i, i + ID_CHUNK));
    if (error) return inserted.filter((r) => r["invoice_no"]).length;
    for (const r of (data ?? []) as { id: string; invoice_no: string | null }[]) {
      if (want.get(r.id) && want.get(r.id) !== r.invoice_no) changed++;
    }
  }
  return changed;
}

async function insertRows(
  sb: Client,
  table: string,
  rows: Row[],
  res: TableResult,
  onRowError?: (row: Row, err: PgErr) => Promise<boolean>,
): Promise<Row[]> {
  const inserted: Row[] = [];
  const dropped = new Set<string>();
  const strip = (r: Row) => {
    if (dropped.size === 0) return r;
    const c = { ...r };
    dropped.forEach((k) => delete c[k]);
    return c;
  };
  const tryInsert = async (batch: Row[]): Promise<PgErr> => {
    for (let n = 0; n < 15; n++) {
      const { error } = await sb.from(table).insert(batch.map(strip));
      const col = missingColumnName(error);
      if (col && !dropped.has(col)) {
        dropped.add(col);
        continue;
      }
      return error;
    }
    return { message: "too many unknown columns" };
  };
  const fail = (err: PgErr) => {
    const k = classifyError(err);
    if (k === "exists") res.existing++;
    else {
      res.failed++;
      res.reasons[k] = (res.reasons[k] ?? 0) + 1;
    }
  };
  for (let i = 0; i < rows.length; i += RESTORE_CHUNK) {
    const batch = rows.slice(i, i + RESTORE_CHUNK);
    const err = await tryInsert(batch);
    if (!err) {
      res.added += batch.length;
      inserted.push(...batch);
      continue;
    }
    for (const row of batch) {
      const e = batch.length === 1 ? err : await tryInsert([row]);
      if (!e) {
        res.added++;
        inserted.push(row);
      } else if (onRowError && (await onRowError(row, e))) {
        res.added++;
        inserted.push(row);
      } else fail(e);
    }
  }
  return inserted;
}

export async function runRestore(
  sb: Client,
  file: BackupFile,
  groups: Set<RestoreGroupKey>,
  opts: { now?: Date; onProgress?: (done: number, total: number, table: string) => void } = {},
): Promise<RestoreResult> {
  const now = opts.now ?? new Date();
  const tables = tablesToRestore(groups);
  const keepReferral = groups.has("referrals");
  const keepRequestLink = groups.has("payreqs");
  const out: RestoreResult = {
    tables: [],
    librariesAdded: 0,
    paymentsRenumbered: 0,
    studentsToBin: 0,
  };
  const insertedIds: Record<string, Set<string>> = {};
  const fileRows = (t: string) => (Array.isArray(file.tables[t]) ? (file.tables[t] as Row[]) : []);

  for (const [i, table] of tables.entries()) {
    opts.onProgress?.(i, tables.length, table);
    const rows = fileRows(table);
    const res: TableResult = {
      table,
      inFile: rows.length,
      added: 0,
      existing: 0,
      failed: 0,
      reasons: {},
    };
    out.tables.push(res);
    if (rows.length === 0) continue;

    const pk = pkOf(table);
    const { set, error } = await existingKeys(
      sb,
      table,
      pk,
      rows.map((r) => r[pk]),
    );
    if (error) {
      if (!isMissingTable(error)) throw error;
      res.missingInDb = true;
      continue;
    }
    res.existing = set.size;
    let missing = rows
      .filter((r) => !set.has(r[pk]))
      .map((r) => prepareRow(table, r, { now, keepReferral, keepRequestLink }));
    if (missing.length === 0) continue;

    let inserted: Row[];
    if (table === "organizations") {
      // One by one, referrers first. A referrer that is gone → keep the library, drop the link.
      missing = sortOrgs(missing);
      inserted = [];
      for (const org of missing) {
        const got = await insertRows(sb, table, [org], res, async (row, err) => {
          if (!row["referred_by"] || !/LP_REFERRAL_/.test(err?.message ?? "")) return false;
          const { error: e2 } = await sb.from(table).insert({ ...row, referred_by: null });
          return !e2;
        });
        inserted.push(...got);
      }
      out.librariesAdded += inserted.length;
    } else if (table === "referral_rewards") {
      // A restored library with referred_by already got a fresh "pending" reward from the
      // database; put the backup's reward (status, ₹, dates) in its place.
      const newOrgs = insertedIds["organizations"] ?? new Set<string>();
      inserted = await insertRows(sb, table, missing, res, async (row, err) => {
        if (classifyError(err) !== "exists" || !newOrgs.has(row["referred_org_id"] as string))
          return false;
        const rest: Row = { ...row };
        delete rest["id"];
        const { error: e2 } = await sb
          .from(table)
          .update(rest)
          .eq("referred_org_id", row["referred_org_id"] as string);
        return !e2;
      });
    } else {
      inserted = await insertRows(sb, table, missing, res);
    }

    insertedIds[table] = new Set(inserted.map((r) => String(r[pk])));
    if (table === "payments") out.paymentsRenumbered += await countRenumbered(sb, inserted);
    if (table === "students") out.studentsToBin += inserted.filter((r) => r["deleted_at"]).length;

    if (table === "booking_freezes") {
      // Adding a freeze pushes its booking's end date by its days. A booking added back
      // in this run already has those days, so set its end date back to the backup's.
      const newBookings = insertedIds["bookings"] ?? new Set<string>();
      const touched = new Set(
        inserted.map((f) => f["booking_id"] as string).filter((id) => newBookings.has(id)),
      );
      const backupEnd = new Map(
        fileRows("bookings").map((b) => [b["id"] as string, b["end_date"]]),
      );
      for (const id of touched) {
        const end = backupEnd.get(id);
        if (end) await sb.from("bookings").update({ end_date: end }).eq("id", id);
      }
    }
  }
  opts.onProgress?.(tables.length, tables.length, "");
  return out;
}

/** Totals per group for the result screen. */
export function groupTotals(
  result: RestoreResult,
  key: RestoreGroupKey,
): {
  added: number;
  existing: number;
  failed: number;
  reasons: Partial<Record<FailKind, number>>;
  missingInDb: boolean;
} {
  const g = group(key);
  const rows = result.tables.filter((t) => g.tables.includes(t.table));
  const reasons: Partial<Record<FailKind, number>> = {};
  for (const r of rows)
    for (const [k, v] of Object.entries(r.reasons))
      reasons[k as FailKind] = (reasons[k as FailKind] ?? 0) + (v ?? 0);
  return {
    added: rows.reduce((n, r) => n + r.added, 0),
    existing: rows.reduce((n, r) => n + r.existing, 0),
    failed: rows.reduce((n, r) => n + r.failed, 0),
    reasons,
    missingInDb: rows.some((r) => r.missingInDb),
  };
}
