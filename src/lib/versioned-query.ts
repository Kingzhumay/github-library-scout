/**
 * Step 6.3 — one helper for every owner / staff list: phone copy + version check
 * (see `version-cache.ts`). Each list says which version lists it reads; the copy is used
 * only when ALL of them are unchanged. No library known, not signed in, version call missing
 * or failed → loads from the server exactly as before.
 */
import { getSupabase } from "@/lib/supabase";
import { loadWithVersionCheck, type VersionList } from "@/lib/version-cache";

/** branch id → library id, filled when the branch list loads (`branch-context.tsx`). */
const branchOrg = new Map<string, string>();

export function rememberBranchOrgs(rows: readonly { id: string; org_id: string | null }[]): void {
  for (const r of rows) if (r?.id && r.org_id) branchOrg.set(r.id, r.org_id);
}

export function orgOfBranch(branchId: string | undefined | null): string | null {
  return (branchId && branchOrg.get(branchId)) || null;
}

/** Test / logout helper. */
export function forgetBranchOrgs(): void {
  branchOrg.clear();
}

export async function versioned<T>(opts: {
  /** Library is found from the branch, unless `orgId` is given. */
  branchId?: string | undefined;
  orgId?: string | null | undefined;
  /** First = main list (key + cap group); the rest = other lists the data reads. */
  lists: readonly [VersionList, ...VersionList[]];
  /** Which copy: list name + filters (+ today's date when the data depends on it). */
  sub: string;
  cacheable?: boolean;
  keep?: (data: T) => boolean;
  isData: (d: unknown) => d is T;
  fetcher: () => Promise<T>;
}): Promise<T> {
  const supabase = getSupabase();
  const orgId = opts.orgId ?? orgOfBranch(opts.branchId);
  if (!supabase || !orgId) return opts.fetcher();
  let userId: string | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    userId = data.session?.user.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) return opts.fetcher();
  const [list, ...also] = opts.lists;
  const r = await loadWithVersionCheck({
    client: supabase,
    userId,
    orgId,
    list,
    also,
    sub: opts.sub,
    cacheable: opts.cacheable,
    ...(opts.keep ? { keep: opts.keep } : {}),
    isData: opts.isData,
    fetcher: opts.fetcher,
  });
  return r.data;
}
