import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ACCENTS,
  defaultAccent,
  getAccent,
  hasOwnAccent,
  resetToDefaultAccent,
  setAccent,
  type Accent,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Colour swatches, plus "Use default theme" to follow the platform default again. */
export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const [accent, setState] = useState<Accent>("orange");
  const [own, setOwn] = useState(false);
  const [def, setDef] = useState<Accent>("orange");
  useEffect(() => {
    setState(getAccent());
    setOwn(hasOwnAccent());
    setDef(defaultAccent());
  }, []);

  return (
    <div className="space-y-2">
      <div
        className={cn(compact ? "grid w-fit grid-cols-3 gap-3 p-1" : "flex flex-wrap gap-3")}
        role="radiogroup"
      >
        {ACCENTS.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            data-accent={a}
            aria-label={t(`menu.accent.${a}`)}
            aria-checked={accent === a}
            onClick={() => {
              // Picking the starred default means "follow the default" again.
              if (a === def) {
                setState(resetToDefaultAccent());
                setOwn(false);
                return;
              }
              setAccent(a);
              setState(a);
              setOwn(true);
            }}
            className={cn(
              "bg-brand-gradient relative size-9 shrink-0 rounded-full transition-transform active:scale-90",
              accent === a && "ring-foreground ring-offset-background ring-2 ring-offset-2",
            )}
          >
            {a === def && (
              <span className="bg-card text-foreground absolute -right-1 -bottom-1 rounded-full px-1 text-[9px] leading-4 font-bold shadow">
                ★
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">
          {t("themePick.defaultIs", { name: t(`menu.accent.${def}`) })}
        </span>
        {own && (
          <button
            type="button"
            onClick={() => {
              setState(resetToDefaultAccent());
              setOwn(false);
            }}
            className="text-primary min-h-8 rounded-full px-2 font-semibold underline-offset-2 hover:underline"
          >
            {t("themePick.useDefault")}
          </button>
        )}
      </div>
    </div>
  );
}
