/**
 * Step 6.2 — phone copy of a list + cheap "anything changed?" version check.
 *
 * Rules (plan/SPEC-v5.md → Step 6, Decisions #2):
 * - The server stays the only source of truth. The phone copy is read-only, never used to write.
 * - Before using a phone copy we call `lp_library_versions(p_org)` (~0.3 KB, straight to
 *   Supabase, one call shared by every list on the screen).
 * - Same version as the copy → show the copy, no download.
 *   Any other number (higher, lower), unknown / odd / missing value → load the list again.
 * - RPC not created yet (migration pending) → old behaviour (always load) + "Database update
 *   needed" note on screen.
 * - Cleared on logout (`clearVersionCache`, called from `signOut`). Keys carry the user id, so
 *   another login on the same phone never sees it.
 */

export const VERSION_LISTS = [
  "students",
  "bookings",
  "payments",
  "seats",
  "shifts",
  "fee_plans",
  "expenses",
  "waitlist",
] as const;
export type VersionList = (typeof VERSION_LISTS)[number];
export type Versions = Record<VersionList, number>;

/** "ok" = version call worked; "missing" = migration not run; "error" = call failed. */
export type VersionCheck = "ok" | "missing" | "error";
export type CacheSource = "phone" | "server";

export const VC_PREFIX = "lp.vc1:";
/** Phone copies kept per library + list (oldest dropped first). */
export const VC_MAX_ENTRIES = 20;
/** One version call is shared by all lists that open within this time. */
export const VERSION_SHARE_MS = 3000;

const isVersion = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** RPC result → versions, or null when anything looks odd (= full reload). */
export function parseVersions(raw: unknown): Versions | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out = {} as Versions;
  for (const k of VERSION_LISTS) {
    if (!isVersion(r[k])) return null;
    out[k] = r[k];
  }
  return out;
}

type Stored<T> = { v: 1; version: number; savedAt: number; data: T };

/** Use the phone copy only when its version is exactly the server's version. */
export function canUseCopy(copyVersion: number | null, serverVersion: number | null): boolean {
  return isVersion(copyVersion) && isVersion(serverVersion) && copyVersion === serverVersion;
}

export function cacheKey(userId: string, orgId: string, list: VersionList, sub: string): string {
  return `${VC_PREFIX}${userId}:${orgId}:${list}:${sub}`;
}

type KV = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

function storage(): KV | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readCopy<T>(
  key: string,
  isData: (d: unknown) => d is T,
  kv: KV | null = storage(),
): { version: number; data: T } | null {
  if (!kv) return null;
  try {
    const raw = kv.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Stored<unknown>>;
    if (s?.v !== 1 || !isVersion(s.version) || !isData(s.data)) {
      kv.removeItem(key);
      return null;
    }
    return { version: s.version, data: s.data };
  } catch {
    try {
      kv.removeItem(key);
    } catch {
      /* ignore */
    }
    return null;
  }
}

function keysWithPrefix(kv: KV, prefix: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < kv.length; i++) {
    const k = kv.key(i);
    if (k && k.startsWith(prefix)) out.push(k);
  }
  return out;
}

export function writeCopy<T>(
  key: string,
  version: number,
  data: T,
  now: number,
  kv: KV | null = storage(),
): void {
  if (!kv || !isVersion(version)) return;
  const value: Stored<T> = { v: 1, version, savedAt: now, data };
  try {
    kv.setItem(key, JSON.stringify(value));
  } catch {
    // Phone storage full: drop all copies, the app just loads from the server.
    clearVersionCache(kv);
    return;
  }
  // Keep at most VC_MAX_ENTRIES copies per user + library + list.
  const group = key.slice(0, key.lastIndexOf(":") + 1);
  const keys = keysWithPrefix(kv, group);
  if (keys.length <= VC_MAX_ENTRIES) return;
  const aged = keys
    .map((k) => {
      try {
        return {
          k,
          at: Number((JSON.parse(kv.getItem(k) ?? "{}") as Stored<unknown>).savedAt) || 0,
        };
      } catch {
        return { k, at: 0 };
      }
    })
    .sort((a, b) => a.at - b.at);
  for (const { k } of aged.slice(0, keys.length - VC_MAX_ENTRIES)) kv.removeItem(k);
}

/** Remove every phone copy (logout). The offline fee outbox is NOT touched. */
export function clearVersionCache(kv: KV | null = storage()): void {
  if (!kv) return;
  try {
    for (const k of keysWithPrefix(kv, VC_PREFIX)) kv.removeItem(k);
  } catch {
    /* ignore */
  }
  shared.clear();
}

// ---- version call (shared) ----

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

export type VersionResult = { check: VersionCheck; versions: Versions | null };

const shared = new Map<string, { at: number; p: Promise<VersionResult> }>();

const missingFn = (e: { code?: string } | null) =>
  !!e && (e.code === "PGRST202" || e.code === "42883");

/** One `lp_library_versions` call per library, shared for VERSION_SHARE_MS. */
export function fetchVersions(
  client: RpcClient,
  orgId: string,
  now: number = Date.now(),
): Promise<VersionResult> {
  const hit = shared.get(orgId);
  if (hit && now - hit.at < VERSION_SHARE_MS) return hit.p;
  const p = (async (): Promise<VersionResult> => {
    try {
      const { data, error } = await client.rpc("lp_library_versions", { p_org: orgId });
      if (error) return { check: missingFn(error) ? "missing" : "error", versions: null };
      const versions = parseVersions(data);
      return { check: versions ? "ok" : "error", versions };
    } catch {
      return { check: "error", versions: null };
    }
  })();
  shared.set(orgId, { at: now, p });
  return p;
}

/** Test helper: forget shared version calls. */
export function resetSharedVersions(): void {
  shared.clear();
}

/**
 * Load one list through the phone copy.
 * `cacheable: false` (e.g. a search) = still loads from the server, never saved.
 */
export async function loadWithVersionCheck<T>(opts: {
  client: RpcClient;
  userId: string | null;
  orgId: string;
  list: VersionList;
  sub: string;
  cacheable?: boolean | undefined;
  isData: (d: unknown) => d is T;
  fetcher: () => Promise<T>;
  now?: number;
  kv?: KV | null;
}): Promise<{ data: T; source: CacheSource; check: VersionCheck }> {
  const now = opts.now ?? Date.now();
  const kv = opts.kv === undefined ? storage() : opts.kv;
  const { check, versions } = await fetchVersions(opts.client, opts.orgId, now);
  const serverVersion = versions ? versions[opts.list] : null;
  const useCache = opts.cacheable !== false && !!opts.userId && check === "ok";
  const key = opts.userId ? cacheKey(opts.userId, opts.orgId, opts.list, opts.sub) : "";
  if (useCache) {
    const copy = readCopy(key, opts.isData, kv);
    if (copy && canUseCopy(copy.version, serverVersion))
      return { data: copy.data, source: "phone", check };
  }
  const data = await opts.fetcher();
  // Save with the version read BEFORE the download: a change during the download only
  // makes the next open load again, never shows old data as new.
  if (useCache && serverVersion !== null) writeCopy(key, serverVersion, data, now, kv);
  return { data, source: "server", check };
}
