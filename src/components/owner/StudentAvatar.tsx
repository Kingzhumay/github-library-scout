import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { initials } from "@/lib/seat-helpers";
import { useStudentPhotoUrls } from "@/lib/student-photos";
import { cn } from "@/lib/utils";

/** Round student photo; falls back to initials when there is no URL or the image fails. */
export function StudentAvatar({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null | undefined;
  className?: string | undefined;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  return (
    <div
      className={cn(
        "bg-brand-gradient text-brand-foreground flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold",
        className,
      )}
    >
      {url && !failed ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        initials(name) || "•"
      )}
    </div>
  );
}

type PhotoStudent = { id: string; thumb_path: string | null; photo_path: string | null };

/**
 * Avatar that opens the full photo on tap. The full-size image is only
 * requested when the viewer opens, so lists stay light (thumbnails only).
 */
export function ViewableAvatar({
  name,
  url,
  student,
  className,
}: {
  name: string;
  url: string | null | undefined;
  student: PhotoStudent | null | undefined;
  className?: string | undefined;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const has = !!student?.photo_path;
  const full = useStudentPhotoUrls(student && has ? [student] : [], "full", open);
  const src = student ? full.data?.[student.id] : undefined;
  useEffect(() => setLoaded(false), [src]);

  if (!has) return <StudentAvatar name={name} url={url} className={className} />;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("students.viewPhoto", { name })}
        className="focus-visible:ring-ring shrink-0 rounded-full focus-visible:ring-2 focus-visible:outline-none"
      >
        <StudentAvatar name={name} url={url} className={className} />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          closeLabel={t("libraries.close")}
          // Above the seat / student dialogs (z-70), which this can open from.
          overlayClassName="z-[85]"
          className="z-[90] w-[min(92vw,22rem)] rounded-[28px] p-4"
        >
          <DialogTitle className="truncate pr-8 text-base">{name}</DialogTitle>
          <div className="bg-muted relative mx-auto aspect-[3/4] w-full overflow-hidden rounded-2xl">
            {url && (
              // Thumbnail shows instantly (blurred) while the sharp photo loads.
              <img
                src={url}
                alt=""
                aria-hidden
                className={cn(
                  "absolute inset-0 size-full scale-105 object-cover blur-md transition-opacity",
                  loaded && "opacity-0",
                )}
              />
            )}
            {src && (
              <img
                src={src}
                alt={name}
                decoding="async"
                onLoad={() => setLoaded(true)}
                className={cn(
                  "absolute inset-0 size-full object-contain transition-opacity duration-300",
                  loaded ? "opacity-100" : "opacity-0",
                )}
              />
            )}
            {!loaded && !full.isError && (
              <Loader2
                className="text-muted-foreground absolute inset-0 m-auto size-6 animate-spin"
                aria-hidden
              />
            )}
            {full.isError && (
              <p className="text-muted-foreground absolute inset-x-0 bottom-3 text-center text-xs">
                {t("students.photoFailed")}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
