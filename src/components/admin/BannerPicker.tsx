import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { AnnouncementBanner } from "@/components/layout/AnnouncementBanner";
import {
  BANNERS,
  KICKERS,
  PALETTES,
  PALETTE_KEYS,
  STICKERS,
  STICKER_KEYS,
  TEMPLATES,
  defaultSpec,
  parseSpec,
  specToString,
  type BannerSpec,
} from "@/lib/banner-styles";
import { READY_ANNOUNCEMENTS, type ReadyKey } from "@/lib/ready-announcements";

const chip =
  "min-h-9 rounded-full border px-3 text-xs font-semibold transition-colors aria-pressed:border-primary aria-pressed:bg-primary/10";

/**
 * 27 Dec: Super Admin picks a ready message, a banner design and its colours, sticker and
 * small top word. Everything is drawn in the app; only a short text goes to the database.
 */
export function BannerPicker({
  value,
  onChange,
  title,
  onReady,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  title: string;
  onReady: (r: { title: string; message: string; banner: string }) => void;
}) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const spec = parseSpec(value);
  const set = (patch: Partial<BannerSpec>) => spec && onChange(specToString({ ...spec, ...patch }));
  const thumbTitle = (fallback: string) => title.trim() || fallback;

  return (
    <div className="grid gap-4">
      <label className="grid gap-1 text-sm font-medium">
        {t("bnr.ready.label")}
        <select
          className="border-input bg-background min-h-11 rounded-xl border px-3 text-sm font-normal"
          value=""
          onChange={(e) => {
            const r = READY_ANNOUNCEMENTS.find((x) => x.key === e.target.value);
            if (!r) return;
            const k = r.key as ReadyKey;
            onReady({
              title: t(`bnr.ready.m.${k}.title`),
              message: t(`bnr.ready.m.${k}.message`),
              banner: r.banner,
            });
          }}
        >
          <option value="">{t("bnr.ready.pick")}</option>
          {READY_ANNOUNCEMENTS.map((r) => (
            <option key={r.key} value={r.key}>
              {t(`bnr.ready.m.${r.key as ReadyKey}.title`)}
            </option>
          ))}
        </select>
        <span className="text-muted-foreground text-xs font-normal">{t("bnr.ready.help")}</span>
      </label>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t("sa27.banner.pick")}</legend>
        <div className="grid max-h-[22rem] grid-cols-2 gap-2 overflow-y-auto p-1">
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-pressed={value === null}
            className={cn(
              "bg-muted text-muted-foreground flex aspect-[3/1] items-center justify-center rounded-2xl text-xs font-semibold ring-2 ring-transparent",
              value === null && "ring-primary",
            )}
          >
            {t("sa27.banner.none")}
          </button>
          {TEMPLATES.map((tp) => {
            const on = spec?.t === tp;
            const str = on && value ? value : specToString(defaultSpec(tp));
            return (
              <button
                key={tp}
                type="button"
                onClick={() => onChange(on ? value : specToString(defaultSpec(tp)))}
                aria-pressed={on}
                aria-label={t(`bnr.t.${tp}`)}
                className={cn("rounded-2xl ring-2 ring-transparent", on && "ring-primary")}
              >
                <AnnouncementBanner style={str} title={thumbTitle(t(`bnr.t.${tp}`))} />
              </button>
            );
          })}
          {more &&
            BANNERS.map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => onChange(b)}
                aria-pressed={value === b}
                aria-label={t(`sa27.banner.s.${b}`)}
                className={cn("rounded-2xl ring-2 ring-transparent", value === b && "ring-primary")}
              >
                <AnnouncementBanner style={b} title={thumbTitle(t(`sa27.banner.s.${b}`))} />
              </button>
            ))}
        </div>
        {!more && (
          <button
            type="button"
            className={cn(chip, "justify-self-start")}
            onClick={() => setMore(true)}
          >
            {t("bnr.more")}
          </button>
        )}
      </fieldset>

      {spec && (
        <div className="grid gap-3 rounded-2xl border p-3">
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t("bnr.colors")}</span>
            <div className="flex flex-wrap gap-2">
              {PALETTE_KEYS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set({ c })}
                  aria-pressed={spec.c === c}
                  aria-label={t(`bnr.c.${c}`)}
                  title={t(`bnr.c.${c}`)}
                  className={cn(
                    "size-9 rounded-full ring-2 ring-transparent ring-offset-2",
                    spec.c === c && "ring-primary",
                  )}
                  style={{
                    background: `linear-gradient(135deg, ${PALETTES[c].a} 50%, ${PALETTES[c].b} 50%)`,
                  }}
                />
              ))}
            </div>
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t("bnr.sticker")}</span>
            <div className="flex flex-wrap gap-1.5">
              {STICKER_KEYS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set({ s })}
                  aria-pressed={spec.s === s}
                  aria-label={s === "none" ? t("bnr.noSticker") : s}
                  className={cn(
                    "flex size-10 items-center justify-center rounded-xl border text-xl",
                    spec.s === s && "border-primary bg-primary/10",
                  )}
                >
                  {s === "none" ? "∅" : STICKERS[s]}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-1.5">
            <span className="text-sm font-medium">{t("bnr.kicker")}</span>
            <div className="flex flex-wrap gap-1.5">
              {KICKERS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => set({ k })}
                  aria-pressed={spec.k === k}
                  className={chip}
                >
                  {k === "none" ? "—" : t(`bnr.k.${k}`)}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
