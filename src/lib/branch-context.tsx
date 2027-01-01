import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { rememberBranchOrgs } from "@/lib/versioned-query";
import { fetchMyProfile, type AppRole } from "@/lib/auth";
import { todayIST } from "@/lib/admin-data";
import { planAllowsAnalytics } from "@/lib/analytics-helpers";
import { getSupabase } from "@/lib/supabase";
import { getViewAs } from "@/lib/view-as";
import { planActive, useTodayIST } from "@/lib/expiry-timer";
import { isMissingDeletedAt } from "@/lib/library-delete";
import { isMissingColumn } from "@/lib/db-errors";
import {
  ALL_OFF,
  normalizeKeepOn,
  serviceMap,
  type ServiceMap,
  type SuspendService,
} from "@/lib/suspend-services";
import { NO_PERMS, effectivePerms, planAllowsStaff, type StaffPerms } from "@/lib/staff-helpers";

export type BranchRow = {
  id: string;
  org_id: string;
  name: string;
  address: string | null;
  total_seats: number;
  general_seats: number;
  default_fee: number | null;
  upi_id: string | null;
  /** Text of the owner's own UPI QR (Step 13E-2b). undefined = migration not run yet. */
  upi_qr?: string | null;
  wifi_text: string | null;
  rules_text: string | null;
  reminder_days: number;
  /** jsonb; the app keeps the library's WhatsApp messages here under "messages". */
  seat_colors?: unknown;
};

export type OrgLimits = {
  max_seats: number | null;
  max_shifts: number | null;
  writable: boolean;
  plan_expiry: string | null;
  /** plans.features.expenses */
  expenses: boolean;
  /** plans.features.analytics (missing key = allowed) */
  analytics: boolean;
  /** plans.features.staff */
  staff: boolean;
  /** plans.features.waitlist (missing key = allowed) */
  waitlist: boolean;
  /** Super Admin moved this library to the recycle bin (Step 13C-3). */
  deleted: boolean;
  /** Super Admin paused the library (writable is false then). */
  suspended: boolean;
  /** Step 8.8a: services Super Admin kept ON during suspend (organizations.suspend_keep_on). */
  keepOn: SuspendService[];
  /**
   * Step 8.8b: may this login change things in this service today? Live library = all true;
   * suspended = only the kept-on ones; plan over / deleted / Super Admin view-as = all false.
   * Same rule as SQL org_service_on(). Use this (not `writable`) for service screens.
   */
  on: ServiceMap;
};

type BranchCtx = {
  role: AppRole | null;
  isOwner: boolean;
  /** What this login may do: owners everything, staff their staff_permissions row. */
  perms: StaffPerms;
  branches: BranchRow[];
  branch: BranchRow | null;
  limits: OrgLimits;
  /** False until the library's plan row has loaded (limits are placeholders until then). */
  limitsReady: boolean;
  isLoading: boolean;
  isError: boolean;
  /** Super admin looking at a library in read-only mode. */
  viewAs: { id: string; name: string } | null;
  setBranchId: (id: string) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
};

const STORAGE_KEY = "lp.activeBranch";
const NO_LIMITS: OrgLimits = {
  max_seats: null,
  max_shifts: null,
  writable: false,
  plan_expiry: null,
  expenses: false,
  analytics: false,
  staff: false,
  waitlist: false,
  deleted: false,
  suspended: false,
  keepOn: [],
  on: ALL_OFF,
};
const noop = () => {};
const Ctx = createContext<BranchCtx>({
  role: null,
  isOwner: false,
  perms: NO_PERMS,
  branches: [],
  branch: null,
  limits: NO_LIMITS,
  limitsReady: false,
  isLoading: false,
  isError: false,
  viewAs: null,
  setBranchId: noop,
  settingsOpen: false,
  setSettingsOpen: noop,
});

export const BRANCH_FIELDS =
  "id, org_id, name, address, total_seats, general_seats, default_fee, upi_id, wifi_text, rules_text, reminder_days, seat_colors";

export function BranchProvider({ children }: { children: ReactNode }) {
  const [branchId, setBranchIdState] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    setBranchIdState(window.localStorage.getItem(STORAGE_KEY));
  }, []);

  const me = useQuery({ queryKey: ["me"], staleTime: 5 * 60 * 1000, queryFn: fetchMyProfile });
  const rawViewAs = me.data?.role === "super_admin" ? getViewAs() : null;
  const viewAsId = rawViewAs?.id ?? null;
  const viewAsName = rawViewAs?.name ?? "";
  // getViewAs() returns a new object each render; keep one stable object per id/name.
  const viewAs = useMemo(
    () => (viewAsId ? { id: viewAsId, name: viewAsName } : null),
    [viewAsId, viewAsName],
  );
  const viewOrg = viewAs?.id ?? null;

  // RLS returns only branches this user may access (owner: all of the org; staff: assigned).
  const branches = useQuery({
    queryKey: ["branches", viewOrg],
    enabled: me.isSuccess,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<BranchRow[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const load = (fields: string) => {
        let q = supabase.from("branches").select(fields);
        // Super admin sees every branch through RLS; narrow to the library being viewed.
        if (viewOrg) q = q.eq("org_id", viewOrg);
        return q.order("created_at");
      };
      let res = await load(`${BRANCH_FIELDS}, upi_qr`);
      // Before the 20261225190000_branch_upi_qr migration runs, load without the QR column.
      if (res.error && isMissingColumn(res.error, "upi_qr")) res = await load(BRANCH_FIELDS);
      if (res.error) throw res.error;
      return (res.data ?? []) as unknown as BranchRow[];
    },
  });
  // Step 6.3: lists find their library from the branch (for the version check). Done during
  // render (not in an effect) so it is ready before child lists start loading. Idempotent.
  if (branches.data) rememberBranchOrgs(branches.data);

  const orgId = viewOrg ?? me.data?.org_id ?? null;
  const org = useQuery({
    queryKey: ["my-org", orgId, !!viewOrg],
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OrgLimits> => {
      const supabase = getSupabase();
      if (!supabase) return NO_LIMITS;
      const cols = "suspended, plan_expiry, plan:plans(max_seats, max_shifts, features)";
      let res = await supabase
        .from("organizations")
        .select(`${cols}, deleted_at, suspend_keep_on`)
        .eq("id", orgId!)
        .maybeSingle();
      // Before the 8.8a migration there is no suspend_keep_on column (= suspend turns all off).
      if (res.error && isMissingColumn(res.error, "suspend_keep_on"))
        res = await supabase
          .from("organizations")
          .select(`${cols}, deleted_at`)
          .eq("id", orgId!)
          .maybeSingle();
      // Before the 13C-3 migration there is no deleted_at column.
      if (res.error && isMissingDeletedAt(res.error))
        res = await supabase.from("organizations").select(cols).eq("id", orgId!).maybeSingle();
      const { data, error } = res;
      if (error) throw error;
      const row = data as unknown as {
        deleted_at?: string | null;
        suspend_keep_on?: unknown;
        suspended: boolean;
        plan_expiry: string | null;
        plan: {
          max_seats: number;
          max_shifts: number;
          features: Record<string, unknown> | null;
        } | null;
      } | null;
      return {
        max_seats: row?.plan?.max_seats ?? null,
        max_shifts: row?.plan?.max_shifts ?? null,
        // Expiry part is re-checked every minute below, so an open app locks at IST midnight.
        writable:
          !viewOrg &&
          !!row &&
          !row.suspended &&
          !row.deleted_at &&
          !!row.plan_expiry &&
          row.plan_expiry >= todayIST(),
        plan_expiry: row?.plan_expiry ?? null,
        expenses: row?.plan?.features?.["expenses"] === true,
        analytics: !!row && planAllowsAnalytics(row.plan?.features),
        staff: !!row && planAllowsStaff(row.plan?.features),
        waitlist: !!row && row.plan?.features?.["waitlist"] !== false,
        deleted: !!row?.deleted_at,
        suspended: !!row?.suspended,
        keepOn: normalizeKeepOn(row?.suspend_keep_on),
        // Filled per render below (expiry can pass while the app is open).
        on: ALL_OFF,
      };
    },
  });

  const today = useTodayIST();
  const isStaff = me.data?.role === "staff";
  const myPerms = useQuery({
    queryKey: ["my-staff-perms"],
    enabled: isStaff,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return null;
      const { data, error } = await supabase
        .from("staff_permissions")
        .select(
          "branch_ids, can_view_seats, can_add_students, can_collect_fees, can_view_analytics, can_view_expenses",
        )
        .eq("user_id", auth.user.id)
        .maybeSingle();
      if (error) throw error;
      return data as (Partial<StaffPerms> & { branch_ids: string[] }) | null;
    },
  });

  const value = useMemo<BranchCtx>(() => {
    const all = branches.data ?? [];
    // Staff only see the branches assigned to them (RLS already filters; this keeps it explicit).
    const list = isStaff ? all.filter((b) => (myPerms.data?.branch_ids ?? []).includes(b.id)) : all;
    const branch = list.find((b) => b.id === branchId) ?? list[0] ?? null;
    return {
      role: viewOrg ? "owner" : (me.data?.role ?? null),
      isOwner: !!viewOrg || me.data?.role === "owner",
      perms: effectivePerms(viewOrg ? "owner" : me.data?.role, myPerms.data),
      branches: list,
      branch,
      limits: org.data
        ? {
            ...org.data,
            writable: org.data.writable && planActive(org.data.plan_expiry, today),
            on: viewOrg
              ? ALL_OFF
              : serviceMap(
                  {
                    suspended: org.data.suspended,
                    plan_expiry: org.data.plan_expiry,
                    deleted_at: org.data.deleted ? "deleted" : null,
                    suspend_keep_on: org.data.keepOn,
                  },
                  today,
                ),
          }
        : NO_LIMITS,
      limitsReady: !!org.data,
      isLoading: branches.isLoading || me.isLoading || (isStaff && myPerms.isLoading),
      isError: branches.isError,
      viewAs,
      setBranchId: (id: string) => {
        window.localStorage.setItem(STORAGE_KEY, id);
        setBranchIdState(id);
      },
      settingsOpen,
      setSettingsOpen,
    };
  }, [
    today,
    branches.data,
    branches.isLoading,
    branches.isError,
    me.data,
    me.isLoading,
    isStaff,
    myPerms.data,
    myPerms.isLoading,
    org.data,
    branchId,
    settingsOpen,
    viewOrg,
    viewAs,
  ]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useBranch = () => useContext(Ctx);
