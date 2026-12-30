import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createStaff,
  listStaff,
  prepareStaffPhotoUpload,
  removeStaff,
  resetStaffPassword,
  saveStaffPhoto,
  updateStaff,
} from "@/lib/create-staff.functions";
import { compressStudentPhoto } from "@/lib/student-photos";
import type { StaffPerms } from "@/lib/staff-helpers";
import { getSupabase } from "@/lib/supabase";
import { STALE_MS } from "@/lib/refresh";

async function accessToken(): Promise<string> {
  const supabase = getSupabase();
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const t = data.session?.access_token;
  if (!t) throw new Error("LP_UNAUTHORIZED");
  return t;
}

async function put(url: string, blob: Blob) {
  const res = await fetch(url, {
    method: "PUT",
    body: blob,
    headers: { "Content-Type": blob.type || "image/webp" },
  });
  if (!res.ok) throw new Error("LP_FAILED");
}

export function useStaffList(enabled: boolean) {
  return useQuery({
    queryKey: ["staff"],
    enabled,
    staleTime: STALE_MS,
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
    resetPassword: async (userId: string) => {
      const out = await resetStaffPassword({ data: { accessToken: await accessToken(), userId } });
      await refresh();
      return out.credentials;
    },
    /** Same compression as student photos: 480px WebP ≤40 KB + 128px thumb ≤8 KB. */
    setPhoto: async (userId: string, file: File) => {
      const { photo, thumb } = await compressStudentPhoto(file);
      const token = await accessToken();
      const signed = await prepareStaffPhotoUpload({ data: { accessToken: token, userId } });
      await Promise.all([put(signed.photoUrl, photo), put(signed.thumbUrl, thumb)]);
      await saveStaffPhoto({ data: { accessToken: token, userId, has: true } });
      await refresh();
    },
    removePhoto: async (userId: string) => {
      await saveStaffPhoto({ data: { accessToken: await accessToken(), userId, has: false } });
      await refresh();
    },
    remove: async (userId: string) => {
      await removeStaff({ data: { accessToken: await accessToken(), userId } });
      await refresh();
    },
  };
}
