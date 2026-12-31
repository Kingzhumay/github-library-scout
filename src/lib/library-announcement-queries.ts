import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "@/lib/supabase";
import {
  LIB_ANN_FIELDS,
  LIB_ANN_FIELDS_PROGRESS,
  isColumnMissing,
  LIB_ANN_LIST_MAX,
  isLibAnnList,
  isLibAnnMissing,
  type LibraryAnnouncement,
} from "@/lib/library-announcement-helpers";
import { versioned } from "@/lib/versioned-query";

export type LibAnnList = { ready: boolean; rows: LibraryAnnouncement[] };

/** Key root refreshed when the `announcements` version moves (`ROOTS_FOR_LIST`). */
export const libAnnKey = (orgId: string | null | undefined) =>
  ["library-announcements", orgId ?? null] as const;

/**
 * The library's own announcements, newest first, with the Step 6 version check
 * (list `announcements`). `ready` is false until the 7.4a migration has run.
 */
export function useLibraryAnnouncements(orgId: string | null | undefined) {
  return useQuery({
    queryKey: libAnnKey(orgId),
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    queryFn: (): Promise<LibAnnList> =>
      versioned({
        orgId: orgId!,
        lists: ["announcements"],
        sub: `library-announcements:${orgId}`,
        keep: (d) => d.ready,
        isData: isLibAnnList,
        fetcher: async (): Promise<LibAnnList> => {
          const supabase = getSupabase();
          if (!supabase) return { ready: false, rows: [] };
          const read = (fields: string) =>
            supabase
              .from("library_announcements")
              .select(fields)
              .eq("org_id", orgId!)
              .order("created_at", { ascending: false })
              .limit(LIB_ANN_LIST_MAX);
          // 7.4d3: progress columns; until the 7.4d2 SQL runs, read the old columns instead.
          let { data, error } = await read(LIB_ANN_FIELDS_PROGRESS);
          if (
            error &&
            isColumnMissing(error) &&
            error.code !== "42P01" &&
            error.code !== "PGRST205"
          )
            ({ data, error } = await read(LIB_ANN_FIELDS));
          if (error) {
            if (isLibAnnMissing(error)) return { ready: false, rows: [] };
            throw error;
          }
          return { ready: true, rows: (data ?? []) as unknown as LibraryAnnouncement[] };
        },
      }),
  });
}
