import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchMyProfile, type AppRole } from "@/lib/auth";
import { todayIST } from "@/lib/admin-data";
import { getSupabase } from "@/lib/supabase";

export type BranchRow = {
  id: string;
  org_id: string;
  name: string;
  address: string | null;
  total_seats: number;
  general_seats: number;
  default_fee: number | null;
  upi_id: string | null;
  wifi_text: string | null;
  rules_text: string | null;
  reminder_days: number;
};

export type OrgLimits = {
  max_seats: number | null;
  max_shifts: number | null;
  writable: boolean;
};

type BranchCtx = {
  role: AppRole | null;
  isOwner: boolean;
  branches: BranchRow[];
  branch: BranchRow | null;
  limits: OrgLimits;
  isLoading: boolean;
  isError: boolean;
  setBranchId: (id: string) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
};

const STORAGE_KEY = "lp.activeBranch";
const noop = () => {};
const Ctx = createContext<BranchCtx>({
  role: null,
  isOwner: false,
  branches: [],
  branch: null,
  limits: { max_seats: null, max_shifts: null, writable: false },
  isLoading: false,
  isError: false,
  setBranchId: noop,
  settingsOpen: false,
  setSettingsOpen: noop,
});

export const BRANCH_FIELDS =
  "id, org_id, name, address, total_seats, general_seats, default_fee, upi_id, wifi_text, rules_text, reminder_days";

export function BranchProvider({ children }: { children: ReactNode }) {
  const [branchId, setBranchIdState] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    setBranchIdState(window.localStorage.getItem(STORAGE_KEY));
  }, []);

  const me = useQuery({ queryKey: ["me"], staleTime: 5 * 60 * 1000, queryFn: fetchMyProfile });

  // RLS returns only branches this user may access (owner: all of the org; staff: assigned).
  const branches = useQuery({
    queryKey: ["branches"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<BranchRow[]> => {
      const supabase = getSupabase();
      if (!supabase) return [];
      const { data, error } = await supabase
        .from("branches")
        .select(BRANCH_FIELDS)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as BranchRow[];
    },
  });

  const orgId = me.data?.org_id ?? null;
  const org = useQuery({
    queryKey: ["my-org", orgId],
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<OrgLimits> => {
      const supabase = getSupabase();
      if (!supabase) return { max_seats: null, max_shifts: null, writable: false };
      const { data, error } = await supabase
        .from("organizations")
        .select("suspended, plan_expiry, plan:plans(max_seats, max_shifts)")
        .eq("id", orgId!)
        .maybeSingle();
      if (error) throw error;
      const row = data as unknown as {
        suspended: boolean;
        plan_expiry: string | null;
        plan: { max_seats: number; max_shifts: number } | null;
      } | null;
      return {
        max_seats: row?.plan?.max_seats ?? null,
        max_shifts: row?.plan?.max_shifts ?? null,
        writable: !!row && !row.suspended && !!row.plan_expiry && row.plan_expiry >= todayIST(),
      };
    },
  });

  const value = useMemo<BranchCtx>(() => {
    const list = branches.data ?? [];
    const branch = list.find((b) => b.id === branchId) ?? list[0] ?? null;
    return {
      role: me.data?.role ?? null,
      isOwner: me.data?.role === "owner",
      branches: list,
      branch,
      limits: org.data ?? { max_seats: null, max_shifts: null, writable: false },
      isLoading: branches.isLoading || me.isLoading,
      isError: branches.isError,
      setBranchId: (id: string) => {
        window.localStorage.setItem(STORAGE_KEY, id);
        setBranchIdState(id);
      },
      settingsOpen,
      setSettingsOpen,
    };
  }, [
    branches.data,
    branches.isLoading,
    branches.isError,
    me.data,
    me.isLoading,
    org.data,
    branchId,
    settingsOpen,
  ]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useBranch = () => useContext(Ctx);
