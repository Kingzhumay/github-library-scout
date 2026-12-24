import { useEffect, useState } from "react";
import { initials } from "@/lib/seat-helpers";
import { cn } from "@/lib/utils";

/** Round student photo; falls back to initials when there is no URL or the image fails. */
export function StudentAvatar({
  name,
  url,
  className,
}: {
  name: string;
  url: string | null | undefined;
  className?: string;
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
