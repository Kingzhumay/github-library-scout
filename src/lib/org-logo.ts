import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";

const LOGO_PX = 256;
const LOGO_MAX_CHARS = 200_000;

/** Shrinks a picked image to a small square-ish data URL (fits the DB check). */
export async function compressLogo(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("LP_NOT_IMAGE");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LOGO_PX / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("LP_FAILED");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  for (const q of [0.85, 0.7, 0.55]) {
    const url = canvas.toDataURL("image/webp", q);
    const out = url.startsWith("data:image/webp") ? url : canvas.toDataURL("image/jpeg", q);
    if (out.length <= LOGO_MAX_CHARS) return out;
  }
  throw new Error("LP_TOO_BIG");
}

/** Missing column (migration not applied yet) → treat as "no logos", never break the page. */
function isMissingColumn(err: { code?: string; message?: string } | null): boolean {
  return (
    !!err && (err.code === "42703" || err.code === "PGRST204" || /logo_url/.test(err.message ?? ""))
  );
}

/** Super admin: logos for every library, by organization id. */
export function useOrgLogos(enabled = true) {
  return useQuery({
    queryKey: ["org-logos"],
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<Record<string, string>> => {
      const supabase = getSupabase();
      if (!supabase) return {};
      const { data, error } = await supabase
        .from("organizations")
        .select("id, logo_url")
        .not("logo_url", "is", null);
      if (error) {
        if (isMissingColumn(error)) return {};
        throw error;
      }
      const out: Record<string, string> = {};
      for (const r of (data ?? []) as { id: string; logo_url: string | null }[])
        if (r.logo_url) out[r.id] = r.logo_url;
      return out;
    },
  });
}

/** Owner / staff: their own library's logo (null when none). */
export function useMyOrgLogo(orgId: string | null | undefined) {
  return useQuery({
    queryKey: ["org-logo", orgId],
    enabled: !!orgId,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<string | null> => {
      const supabase = getSupabase();
      if (!supabase) return null;
      const { data, error } = await supabase
        .from("organizations")
        .select("logo_url")
        .eq("id", orgId!)
        .maybeSingle();
      if (error) return null;
      return (data as { logo_url: string | null } | null)?.logo_url ?? null;
    },
  });
}

export function useSaveOrgLogo() {
  const queryClient = useQueryClient();
  return async (orgId: string, logo: string | null) => {
    const supabase = getSupabase();
    if (!supabase) throw new Error("LP_NOT_CONFIGURED");
    const { error } = await supabase
      .from("organizations")
      .update({ logo_url: logo })
      .eq("id", orgId);
    if (error) throw new Error(isMissingColumn(error) ? "LP_LOGO_PENDING" : "LP_FAILED");
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["org-logos"] }),
      queryClient.invalidateQueries({ queryKey: ["org-logo", orgId] }),
    ]);
  };
}
