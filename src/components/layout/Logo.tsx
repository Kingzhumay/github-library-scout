import { BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";

export function Logo({
  className,
  showName = true,
}: {
  className?: string | undefined;
  showName?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span className="bg-brand-gradient text-brand-foreground flex size-9 shrink-0 items-center justify-center rounded-xl">
        <BookOpen className="size-5" strokeWidth={1.75} aria-hidden />
      </span>
      {showName ? <span className="text-base font-bold tracking-tight">LibraryPro</span> : null}
    </span>
  );
}
