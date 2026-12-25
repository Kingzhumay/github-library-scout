import { useRef, useState } from "react";
import { Building2, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { compressLogo } from "@/lib/org-logo";
import { cn } from "@/lib/utils";

/** Square logo preview; null = placeholder icon. */
export function OrgLogo({
  src,
  name,
  className,
}: {
  src: string | null | undefined;
  name: string;
  className?: string;
}) {
  return src ? (
    <img
      src={src}
      alt={name}
      className={cn("bg-muted size-12 shrink-0 rounded-2xl object-cover", className)}
    />
  ) : (
    <span
      className={cn(
        "bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center rounded-2xl",
        className,
      )}
      aria-hidden
    >
      <Building2 className="size-1/2" strokeWidth={1.75} />
    </span>
  );
}

/** Pick (camera or gallery), preview and remove a library logo / photo. */
export function OrgLogoPicker({
  value,
  onChange,
  name,
  busy = false,
}: {
  value: string | null;
  onChange: (logo: string | null) => void | Promise<void>;
  name: string;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setWorking(true);
    try {
      await onChange(await compressLogo(file));
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      toast.error(
        t(
          code === "LP_LOGO_PENDING"
            ? "orgLogo.pending"
            : code === "LP_TOO_BIG"
              ? "orgLogo.tooBig"
              : "orgLogo.failed",
        ),
      );
    } finally {
      setWorking(false);
      if (input.current) input.current.value = "";
    }
  };
  const loading = working || busy;
  return (
    <div className="flex items-center gap-4">
      <OrgLogo src={value} name={name} className="size-20" />
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11 rounded-full"
          disabled={loading}
          onClick={() => input.current?.click()}
        >
          {loading ? (
            <Loader2 className="animate-spin" strokeWidth={1.75} aria-hidden />
          ) : (
            <ImagePlus strokeWidth={1.75} aria-hidden />
          )}
          {value ? t("orgLogo.change") : t("orgLogo.add")}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            className="text-destructive min-h-11 rounded-full"
            disabled={loading}
            onClick={() => void onChange(null)}
          >
            <Trash2 strokeWidth={1.75} aria-hidden />
            {t("orgLogo.remove")}
          </Button>
        )}
      </div>
    </div>
  );
}
