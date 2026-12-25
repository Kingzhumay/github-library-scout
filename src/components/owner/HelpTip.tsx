import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** Small ⓘ button: tap to see a one-line, plain-language explanation. */
export function HelpTip({ text, className }: { text: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("help.whatIsThis")}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "text-muted-foreground hover:text-foreground inline-flex size-7 shrink-0 items-center justify-center rounded-full",
            className,
          )}
        >
          <Info className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        className="z-[95] w-64 rounded-xl p-3 text-xs leading-snug"
        onClick={(e) => e.stopPropagation()}
      >
        {text}
      </PopoverContent>
    </Popover>
  );
}
