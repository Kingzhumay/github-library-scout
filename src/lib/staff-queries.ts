import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createStaff, listStaff, removeStaff, updateStaff } from "@/lib/create-staff.functions";
import type { StaffPerms } from "@/lib/staff-helpers";
import { getSupabase } from "@/lib/supabase";

async function accessToken(): Promise<string> {
  const supabase = getSupabase();
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const t = data.session?.access_token;
  if (!t) throw new Error("LP_UNAUTHORIZED");
  return t;
}

export function useStaffList(enabled: boolean) {
  return useQuery({
    queryKey: ["staff"],
    enabled,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => listStaff({ data: { accessToken: await accessToken() } }),
  });
}

export function useStaffActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["staff"] });
  return {
    create: async (mobile: string, branchIds: string[], perms: StaffPerms) => {
      const out = await createStaff({
        data: { accessToken: await accessToken(), mobile, branchIds, perms },
      });
      await refresh();
      return out.credentials;
    },
    update: async (userId: string, branchIds: string[], perms: StaffPerms) => {
      await updateStaff({ data: { accessToken: await accessToken(), userId, branchIds, perms } });
      await refresh();
    },
    remove: async (userId: string) => {
      await removeStaff({ data: { accessToken: await accessToken(), userId } });
      await refresh();
    },
  };
}
