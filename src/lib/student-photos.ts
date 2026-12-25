import imageCompression from "browser-image-compression";
import { useQuery } from "@tanstack/react-query";
import { PHOTO_MAX_BYTES, PHOTO_MAX_PX, THUMB_MAX_BYTES, THUMB_MAX_PX } from "@/lib/photo-helpers";
import {
  deleteStudentForever,
  getStudentPhotoUrls,
  prepareStudentPhotoUpload,
} from "@/lib/student-photo.functions";
import { getSupabase } from "@/lib/supabase";

async function accessToken(): Promise<string> {
  const supabase = getSupabase();
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  const t = data.session?.access_token;
  if (!t) throw new Error("LP_UNAUTHORIZED");
  return t;
}

async function shrink(file: File | Blob, px: number, bytes: number): Promise<Blob> {
  const input = file instanceof File ? file : new File([file], "photo", { type: file.type });
  return imageCompression(input, {
    maxWidthOrHeight: px,
    maxSizeMB: bytes / (1024 * 1024),
    fileType: "image/webp",
    initialQuality: 0.8,
    useWebWorker: true,
    maxIteration: 15,
  });
}

/** 480px WebP under 40 KB, and a 128px thumbnail under 8 KB made from the original so it stays sharp. */
export async function compressStudentPhoto(file: File): Promise<{ photo: Blob; thumb: Blob }> {
  const photo = await shrink(file, PHOTO_MAX_PX, PHOTO_MAX_BYTES);
  const thumb = await shrink(file, THUMB_MAX_PX, THUMB_MAX_BYTES);
  if (photo.size > PHOTO_MAX_BYTES || thumb.size > THUMB_MAX_BYTES) throw new Error("LP_TOO_BIG");
  return { photo, thumb };
}

async function put(url: string, blob: Blob) {
  const res = await fetch(url, {
    method: "PUT",
    body: blob,
    headers: { "Content-Type": blob.type || "image/webp" },
  });
  if (!res.ok) throw new Error("LP_UPLOAD_FAILED");
}

/** Uploads both files to R2 with signed URLs, then saves the paths on the student row (RLS). */
export async function uploadStudentPhoto(studentId: string, files: { photo: Blob; thumb: Blob }) {
  const signed = await prepareStudentPhotoUpload({
    data: { accessToken: await accessToken(), studentId },
  });
  await Promise.all([put(signed.photoUrl, files.photo), put(signed.thumbUrl, files.thumb)]);
  const supabase = getSupabase();
  if (!supabase) throw new Error("LP_FAILED");
  const { error } = await supabase
    .from("students")
    .update({ photo_path: signed.photoPath, thumb_path: signed.thumbPath })
    .eq("id", studentId);
  if (error) throw new Error("LP_FAILED");
}

export async function removeStudentForever(studentId: string) {
  await deleteStudentForever({ data: { accessToken: await accessToken(), studentId } });
}

/**
 * Signed read URLs (valid 1 hour) for students that have a stored photo.
 * Cached 50 minutes so lists don't re-sign on every render.
 */
export function useStudentPhotoUrls(
  students: { id: string; thumb_path: string | null; photo_path: string | null }[],
  size: "thumb" | "full",
  enabled = true,
) {
  const ids = students
    .filter((s) => (size === "thumb" ? s.thumb_path : s.photo_path))
    .map((s) => s.id)
    .sort();
  return useQuery({
    queryKey: ["student-photos", size, ids],
    enabled: enabled && ids.length > 0,
    staleTime: 50 * 60 * 1000,
    gcTime: 55 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const t = await accessToken();
      // The server signs at most 50 per call; seat grids can have more.
      const chunks: string[][] = [];
      for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50));
      const parts = await Promise.all(
        chunks.map((c) => getStudentPhotoUrls({ data: { accessToken: t, studentIds: c, size } })),
      );
      return Object.assign({}, ...parts) as Record<string, string>;
    },
  });
}
