import { DEVICE_KEY_RE } from "@/lib/student-login-helpers";

/**
 * Step 8.4b — this phone's random device key (32 random bytes, base64url, 43 chars).
 * Kept in IndexedDB (and a localStorage copy as backup); `navigator.storage.persist()`
 * is asked so the browser doesn't clear it on its own. The Worker only ever saves its
 * SHA-256 hash. Lost key (browser data cleared / new phone) = "new phone" → self move
 * once per 30 days with the PIN.
 */
const DB = "librarypro-student";
const STORE = "kv";
const KEY = "device-key";
const LS_KEY = "lp-student-device-key";

export function newDeviceKey(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idb<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore) => IDBRequest,
): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const req = run(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function lsGet(): string | null {
  try {
    return localStorage.getItem(LS_KEY);
  } catch {
    return null;
  }
}
function lsSet(v: string) {
  try {
    localStorage.setItem(LS_KEY, v);
  } catch {
    /* private mode: IndexedDB copy still works */
  }
}

/** This phone's key; made once on first login and reused after that. */
export async function getDeviceKey(): Promise<string> {
  const db = await openDb();
  const fromDb = db ? await idb<string>(db, "readonly", (s) => s.get(KEY)) : null;
  const found = [fromDb, lsGet()].find((k): k is string => !!k && DEVICE_KEY_RE.test(k));
  const key = found ?? newDeviceKey();
  if (db && fromDb !== key) await idb(db, "readwrite", (s) => s.put(key, KEY));
  if (lsGet() !== key) lsSet(key);
  db?.close();
  if (!found) {
    try {
      await navigator.storage?.persist?.();
    } catch {
      /* not supported: key still saved, browser just may clear it */
    }
  }
  return key;
}
