import { useId, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Frame, Megaphone, titleSize } from "@/components/layout/banner-kit";
import {
  PALETTES,
  STICKERS,
  type BannerSpec,
  type Palette,
  type StickerKey,
} from "@/lib/banner-styles";

/**
 * 27 Dec: 15 customisable banner templates (colours, sticker, small top word), based on the
 * owner's reference pictures: hanging cloth banner, pinned paper notice, paper texture,
 * cork board collage, pinned bar, quote card, wavy sticker, layered waves and sale stickers.
 * Everything is SVG + CSS with system fonts: no images or fonts to download, so a list of
 * banners loads as fast as plain text and Supabase only stores a short text like
 * "t=tape;c=sun;s=mega;k=important".
 */

const HEAVY = "'Arial Black','Segoe UI Black','Helvetica Neue',system-ui,sans-serif";
const ROUND = "'Arial Rounded MT Bold','Nunito','Trebuchet MS',system-ui,sans-serif";
const SERIF = "'Cooper Black','Georgia','Times New Roman',serif";
const HAND = "'Segoe Print','Bradley Hand','Chalkboard SE','Comic Sans MS',cursive";

type P = { title: string; kicker: string; p: Palette; s: StickerKey; uid: string };

function Sticker({
  s,
  className,
  rotate = -8,
}: {
  s: StickerKey;
  className: string;
  rotate?: number;
}) {
  if (s === "none") return null;
  return (
    <div
      className={`absolute flex aspect-square items-center justify-center rounded-full bg-white ${className}`}
      style={{
        transform: `rotate(${rotate}deg)`,
        boxShadow: "0 0.6cqw 1.4cqw rgba(0,0,0,.25)",
        border: "0.7cqw solid #fff",
      }}
    >
      {s === "mega" ? (
        <svg viewBox="0 0 100 100" className="h-[78%] w-[78%]">
          <Megaphone />
        </svg>
      ) : (
        <span style={{ fontSize: "5.2cqw", lineHeight: 1 }}>{STICKERS[s]}</span>
      )}
    </div>
  );
}

function Title({
  title,
  size,
  style,
  className,
}: {
  title: string;
  size: number;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <span
      className={`font-black ${className ?? ""}`}
      style={{ ...titleSize(title, size), ...style }}
    >
      {title}
    </span>
  );
}

function Kicker({
  text,
  style,
  className,
}: {
  text: string;
  style?: CSSProperties;
  className?: string;
}) {
  if (!text) return null;
  return (
    <span
      className={`inline-block font-extrabold tracking-[0.18em] uppercase ${className ?? ""}`}
      style={{ fontSize: "2.4cqw", lineHeight: 1.1, ...style }}
    >
      {text}
    </span>
  );
}

const Center = ({ children, className }: { children: ReactNode; className: string }) => (
  <div
    className={`absolute flex flex-col items-center justify-center gap-[1.2cqw] text-center ${className}`}
  >
    {children}
  </div>
);

/* 1. Hanging cloth banner on a string, yellow burst (reference 1). */
function Tape({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{ background: `radial-gradient(circle at 50% 45%, ${p.a}, ${p.b})` }}
      />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path d="M0 6 Q150 26 300 6" stroke={p.ink} strokeWidth="1.2" fill="none" />
        <path d="M58 14 L58 22 M242 14 L242 22" stroke={p.ink} strokeWidth="1.2" />
        <path
          d="M54 20 L246 20 L242 50 L246 84 L54 84 L58 50 Z"
          fill="rgba(0,0,0,.15)"
          transform="translate(2 3)"
        />
        <path d="M54 20 L246 20 L242 50 L246 84 L54 84 L58 50 Z" fill={p.paper} />
        <circle cx="60" cy="25" r="2.2" fill={p.ink} />
        <circle cx="240" cy="25" r="2.2" fill={p.ink} />
      </svg>
      <Center className="top-[24%] right-[22%] bottom-[18%] left-[22%]">
        <Kicker text={kicker} style={{ color: p.b }} />
        <Title title={title} size={10.2} style={{ color: p.ink, fontFamily: HEAVY }} />
      </Center>
      <Sticker s={s} className="bottom-[6%] left-[3%] h-[38%]" />
    </Frame>
  );
}

/* 2. Pinned paper notice with a curled corner on orange (reference 2). */
function Pinned({ title, kicker, p, s }: P) {
  const words = title.split(" ");
  const half = Math.ceil(words.length / 2);
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{ background: `repeating-linear-gradient(135deg, ${p.a} 0 12%, ${p.b} 12% 24%)` }}
      />
      <div
        className="absolute top-[12%] right-[14%] bottom-[8%] left-[14%] rounded-sm"
        style={{
          background: `linear-gradient(225deg, transparent 6%, ${p.soft} 6%, ${p.soft} 7.5%, ${p.paper} 7.5%)`,
          transform: "rotate(-1.2deg)",
          boxShadow: "0 1.2cqw 2cqw rgba(0,0,0,.25)",
        }}
      />
      <svg className="absolute top-[3%] left-1/2 h-[20%] -translate-x-1/2" viewBox="0 0 20 24">
        <circle cx="10" cy="8" r="7" fill={p.b} stroke="rgba(0,0,0,.3)" />
        <circle cx="8" cy="6" r="2" fill="rgba(255,255,255,.6)" />
        <path d="M10 15 L10 23" stroke="#555" strokeWidth="1.5" />
      </svg>
      <Center className="top-[22%] right-[18%] bottom-[14%] left-[18%]">
        <Kicker text={kicker} style={{ color: p.ink, opacity: 0.6 }} />
        <span style={{ ...titleSize(title, 10.2), fontFamily: HEAVY }} className="font-black">
          <span style={{ color: p.ink }}>{words.slice(0, half).join(" ")}</span>{" "}
          <span style={{ color: p.b }}>{words.slice(half).join(" ")}</span>
        </span>
      </Center>
      <Sticker s={s} className="right-[3%] bottom-[8%] h-[34%]" rotate={10} />
    </Frame>
  );
}

/* 3. Soft paper texture, big friendly serif (reference 3). */
function Paper({ title, kicker, p, s, uid }: P) {
  return (
    <Frame>
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <defs>
          <filter id={`${uid}-crumple`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" />
            <feDiffuseLighting lightingColor={p.paper} surfaceScale="1.6">
              <feDistantLight azimuth="45" elevation="60" />
            </feDiffuseLighting>
          </filter>
        </defs>
        <rect width="300" height="100" fill={p.soft} />
        <rect
          width="300"
          height="100"
          filter={`url(#${uid}-crumple)`}
          opacity="0.55"
          style={{ mixBlendMode: "multiply" }}
        />
      </svg>
      <Center className="inset-x-[12%] inset-y-[14%]">
        <Kicker text={kicker} style={{ color: p.a }} />
        <Title title={title} size={12.3} style={{ color: p.b, fontFamily: SERIF }} />
      </Center>
      <Sticker s={s} className="top-[8%] right-[4%] h-[32%]" />
    </Frame>
  );
}

/* 4. Cork board collage: clipped paper, letter tiles, hand-drawn arrow (reference 4). */
function Cork({ title, kicker, p, s, uid }: P) {
  return (
    <Frame>
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <pattern id={`${uid}-cork`} width="8" height="8" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill="#C79A5E" />
            <circle cx="2" cy="2" r="0.9" fill="#A97B43" />
            <circle cx="6" cy="5" r="0.7" fill="#DDB57E" />
          </pattern>
        </defs>
        <rect width="300" height="100" fill={`url(#${uid}-cork)`} />
        <rect x="38" y="14" width="200" height="80" fill={p.paper} transform="rotate(-2 138 54)" />
        <rect x="128" y="8" width="22" height="12" rx="2" fill={p.ink} />
        <path
          d="M252 30 q18 10 6 34 m0 0 l-6 -6 m6 6 l6 -5"
          stroke={p.paper}
          strokeWidth="2.4"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute top-[22%] right-[22%] bottom-[12%] left-[15%] flex flex-col items-center justify-center gap-[1.4cqw] text-center">
        {kicker && (
          <div className="flex flex-wrap justify-center gap-[0.5cqw]">
            {[...kicker].map((ch, i) => (
              <span
                key={i}
                className="inline-flex items-center justify-center rounded-[0.6cqw] font-black uppercase"
                style={{
                  fontSize: "2.2cqw",
                  minWidth: "3.2cqw",
                  height: "3.4cqw",
                  background: ch === " " ? "transparent" : i % 2 ? p.a : p.ink,
                  color: "#fff",
                  transform: `rotate(${((i % 3) - 1) * 4}deg)`,
                }}
              >
                {ch}
              </span>
            ))}
          </div>
        )}
        <Title
          title={title}
          size={10.2}
          style={{ color: p.b, fontFamily: ROUND, WebkitTextStroke: "0.15cqw #fff" }}
        />
      </div>
      <Sticker s={s} className="right-[3%] bottom-[6%] h-[36%]" rotate={8} />
    </Frame>
  );
}

/* 5. Pale bar held by two pins (reference 5). */
function Pins({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div className="absolute inset-0" style={{ background: p.paper }} />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path d="M30 0 V32 M270 0 V32" stroke={p.ink} strokeWidth="1.2" />
        <rect
          x="18"
          y="28"
          width="264"
          height="56"
          rx="3"
          fill={p.soft}
          stroke={p.a}
          strokeWidth="1.5"
        />
        <circle cx="30" cy="34" r="4" fill={p.a} stroke={p.ink} strokeWidth="1" />
        <circle cx="270" cy="34" r="4" fill={p.a} stroke={p.ink} strokeWidth="1" />
      </svg>
      <Center className="top-[34%] right-[14%] bottom-[20%] left-[14%]">
        <Kicker text={kicker} style={{ color: p.b }} />
        <Title title={title} size={9.4} style={{ color: p.ink, fontFamily: HEAVY }} />
      </Center>
      <Sticker s={s} className="top-[4%] right-[6%] h-[30%]" rotate={12} />
    </Frame>
  );
}

/* 6. Quote card with offset shadow (reference 6). */
function Quote({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div className="absolute inset-0" style={{ background: p.soft }} />
      <div
        className="absolute top-[16%] right-[11%] bottom-[10%] left-[13%]"
        style={{ background: p.a }}
      />
      <div
        className="absolute top-[10%] right-[14%] bottom-[16%] left-[10%] border-[0.3cqw]"
        style={{ background: p.paper, borderColor: p.ink }}
      />
      <span
        className="absolute top-[2%] left-[12%] font-black"
        style={{ fontSize: "12cqw", lineHeight: 1, color: p.ink, fontFamily: SERIF }}
      >
        “
      </span>
      <span
        className="absolute right-[16%] bottom-[-14%] font-black"
        style={{ fontSize: "12cqw", lineHeight: 1, color: p.ink, fontFamily: SERIF }}
      >
        ”
      </span>
      <Center className="top-[18%] right-[20%] bottom-[24%] left-[17%]">
        <Kicker text={kicker} style={{ color: p.b }} />
        <Title title={title} size={8.7} style={{ color: p.ink, fontFamily: SERIF }} />
      </Center>
      <Sticker s={s} className="right-[2%] bottom-[4%] h-[32%]" />
    </Frame>
  );
}

/* 7. Thick wavy line sticker (reference 7). */
function Squiggle({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div className="absolute inset-0" style={{ background: p.paper }} />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path
          d="M-5 22 q15 -18 30 0 t30 0 t30 0 t30 0"
          stroke={p.a}
          strokeWidth="9"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d="M185 84 q15 -18 30 0 t30 0 t30 0 t30 0"
          stroke={p.b}
          strokeWidth="9"
          fill="none"
          strokeLinecap="round"
        />
        <circle cx="270" cy="22" r="9" fill={p.soft} />
        <circle cx="26" cy="80" r="6" fill={p.soft} />
      </svg>
      <Center className="inset-x-[10%] inset-y-[22%]">
        <Kicker text={kicker} style={{ color: p.b }} />
        <Title title={title} size={10.9} style={{ color: p.ink, fontFamily: HEAVY }} />
      </Center>
      <Sticker s={s} className="top-[8%] right-[4%] h-[32%]" rotate={10} />
    </Frame>
  );
}

/* 8. Layered organic waves on one side (reference 8). */
function Waves({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div className="absolute inset-0" style={{ background: p.soft }} />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path d="M0 0 H110 C80 30 120 60 70 100 H0 Z" fill={p.a} />
        <path d="M0 0 H70 C45 30 85 65 40 100 H0 Z" fill={p.b} />
        <path d="M0 0 H34 C20 40 44 70 18 100 H0 Z" fill={p.paper} opacity="0.5" />
      </svg>
      <div className="absolute top-[14%] right-[6%] bottom-[14%] left-[40%] flex flex-col justify-center gap-[1.2cqw] text-left">
        <Kicker text={kicker} style={{ color: p.b }} />
        <Title title={title} size={10.2} style={{ color: p.ink, fontFamily: HEAVY }} />
      </div>
      <Sticker s={s} className="top-[30%] left-[8%] h-[40%]" />
    </Frame>
  );
}

/* 9. Scalloped seal badge (reference 9). */
function Seal({ title, kicker, p, s }: P) {
  const pts = Array.from({ length: 48 }, (_, i) => {
    const r = i % 2 ? 44 : 50;
    const a = (i / 48) * Math.PI * 2;
    return `${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(120deg, ${p.soft}, ${p.paper})` }}
      />
      <div className="absolute top-[8%] bottom-[8%] left-[4%] aspect-square">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-6">
          <polygon points={pts} fill={p.b} />
          <circle
            cx="50"
            cy="50"
            r="36"
            fill="none"
            stroke="#fff"
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center p-[18%] text-center">
          {s !== "none" ? (
            <span style={{ fontSize: "8cqw", lineHeight: 1 }}>
              {s === "mega" ? "📢" : STICKERS[s]}
            </span>
          ) : (
            <span
              className="font-black text-white uppercase"
              style={{ fontSize: "3cqw", lineHeight: 1 }}
            >
              {kicker || "★"}
            </span>
          )}
        </div>
      </div>
      <div className="absolute top-[12%] right-[5%] bottom-[12%] left-[38%] flex flex-col justify-center gap-[1cqw]">
        {s !== "none" && <Kicker text={kicker} style={{ color: p.b }} />}
        <Title title={title} size={10.2} style={{ color: p.ink, fontFamily: HEAVY }} />
      </div>
    </Frame>
  );
}

/* 10. Folded ribbon flag (reference 9, "BIG SALE"). */
function Ribbon({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div className="absolute inset-0" style={{ background: p.soft }} />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path d="M8 34 H40 V80 H8 L20 57 Z" fill={p.b} />
        <path d="M292 34 H260 V80 H292 L280 57 Z" fill={p.b} />
        <path d="M30 26 H270 V72 H30 Z" fill={p.a} />
        <path d="M30 72 L40 80 V72 Z M270 72 L260 80 V72 Z" fill="rgba(0,0,0,.35)" />
      </svg>
      <Kicker
        text={kicker}
        className="absolute top-[6%] left-1/2 -translate-x-1/2"
        style={{ color: p.b }}
      />
      <Center className="top-[28%] right-[13%] bottom-[30%] left-[13%]">
        <Title title={title} size={9.4} style={{ color: p.ink, fontFamily: HEAVY }} />
      </Center>
      <Sticker s={s} className="right-[4%] bottom-[2%] h-[30%]" rotate={12} />
    </Frame>
  );
}

/* 11. Dark pill with a round badge (reference 9, "NEW COLLECTION"). */
function Pill({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(90deg, ${p.soft}, ${p.paper})` }}
      />
      <div
        className="absolute top-[18%] right-[4%] bottom-[18%] left-[4%] rounded-full"
        style={{ background: p.ink }}
      />
      <div
        className="absolute top-[10%] bottom-[10%] left-[2%] flex aspect-square items-center justify-center rounded-full text-center"
        style={{ background: p.a, border: `0.8cqw solid ${p.paper}` }}
      >
        {s !== "none" ? (
          <span style={{ fontSize: "8cqw", lineHeight: 1 }}>{STICKERS[s]}</span>
        ) : (
          <span
            className="px-[8%] font-black text-white uppercase"
            style={{ fontSize: "2.6cqw", lineHeight: 1 }}
          >
            {kicker || "★"}
          </span>
        )}
      </div>
      <div className="absolute top-[22%] right-[8%] bottom-[22%] left-[33%] flex flex-col justify-center gap-[0.8cqw]">
        {s !== "none" && <Kicker text={kicker} style={{ color: p.a }} />}
        <Title title={title} size={8.7} style={{ color: "#fff", fontFamily: HEAVY }} />
      </div>
    </Frame>
  );
}

/* 12. Two-tone folded banner (reference 9, "EXCLUSIVE PRODUCTS"). */
function Origami({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div className="absolute inset-0" style={{ background: p.paper }} />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path d="M14 14 H286 L278 46 L286 70 H14 L22 46 Z" fill={p.a} />
        <path d="M40 70 H260 V88 H40 Z" fill={p.soft} stroke={p.a} strokeWidth="1.2" />
        <path d="M40 70 L52 62 H248 L260 70 Z" fill={p.b} />
      </svg>
      <Center className="top-[16%] right-[12%] bottom-[34%] left-[12%]">
        <Title title={title} size={9.0} style={{ color: "#fff", fontFamily: HEAVY }} />
      </Center>
      <Kicker
        text={kicker}
        className="absolute bottom-[14%] left-1/2 -translate-x-1/2"
        style={{ color: p.b }}
      />
      <Sticker s={s} className="top-[2%] right-[2%] h-[30%]" rotate={14} />
    </Frame>
  );
}

/* 13. Sticky note with tape. */
function Sticky({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{
          background: `${p.b}`,
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.12) 1px, transparent 1px)",
          backgroundSize: "4cqw 4cqw",
        }}
      />
      <div
        className="absolute top-[12%] right-[16%] bottom-[10%] left-[16%]"
        style={{
          background: p.soft,
          transform: "rotate(-2deg)",
          boxShadow: "0 1.2cqw 2cqw rgba(0,0,0,.3)",
        }}
      />
      <div
        className="absolute top-[6%] left-1/2 h-[12%] w-[18%] -translate-x-1/2 rotate-3"
        style={{ background: "rgba(255,255,255,.65)" }}
      />
      <Center className="top-[20%] right-[20%] bottom-[16%] left-[20%]">
        <Kicker text={kicker} style={{ color: p.b, fontFamily: HAND, letterSpacing: "0.05em" }} />
        <Title title={title} size={10.2} style={{ color: p.ink, fontFamily: HAND }} />
      </Center>
      <Sticker s={s} className="right-[3%] bottom-[6%] h-[36%]" rotate={10} />
    </Frame>
  );
}

const CONFETTI = [
  [12, 18, 0],
  [40, 80, 1],
  [70, 12, 2],
  [98, 64, 0],
  [130, 22, 1],
  [160, 86, 2],
  [190, 10, 0],
  [220, 70, 1],
  [250, 20, 2],
  [280, 84, 0],
  [24, 52, 2],
  [272, 46, 1],
] as const;

/* 14. Celebration confetti. */
function Confetti({ title, kicker, p, s }: P) {
  const cols = ["#fff", p.soft, p.a];
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(135deg, ${p.b}, ${p.a})` }}
      />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        {CONFETTI.map(([x, y, k], i) =>
          k === 1 ? (
            <circle key={i} cx={x} cy={y} r="3" fill={cols[i % 3]} />
          ) : (
            <rect
              key={i}
              x={x}
              y={y}
              width="7"
              height="3"
              rx="1"
              fill={cols[i % 3]}
              transform={`rotate(${i * 37} ${x} ${y})`}
            />
          ),
        )}
      </svg>
      <Center className="inset-x-[12%] inset-y-[14%]">
        {kicker && (
          <Kicker
            text={kicker}
            className="rounded-full px-[2cqw] py-[0.6cqw]"
            style={{ background: "#fff", color: p.b }}
          />
        )}
        <Title
          title={title}
          size={10.9}
          style={{ color: "#fff", fontFamily: HEAVY, textShadow: "0 0.5cqw 0 rgba(0,0,0,.25)" }}
        />
      </Center>
      <Sticker s={s} className="bottom-[6%] left-[3%] h-[34%]" />
    </Frame>
  );
}

/* 15. Lined notebook page. */
function Notebook({ title, kicker, p, s }: P) {
  return (
    <Frame>
      <div
        className="absolute inset-0"
        style={{
          background: p.paper,
          backgroundImage: `repeating-linear-gradient(transparent 0 7cqw, ${p.a}55 7cqw calc(7cqw + 1px))`,
        }}
      />
      <div className="absolute inset-y-0 left-[12%] w-[0.3cqw]" style={{ background: "#E5484D" }} />
      {[22, 50, 78].map((t) => (
        <div
          key={t}
          className="absolute left-[4%] aspect-square h-[10%] rounded-full"
          style={{
            top: `${t - 5}%`,
            background: p.soft,
            boxShadow: "inset 0 0.3cqw 0.4cqw rgba(0,0,0,.2)",
          }}
        />
      ))}
      <svg className="absolute top-[8%] right-[4%] h-[30%]" viewBox="0 0 40 40">
        <path
          d="M20 3 L25 15 L38 16 L28 24 L31 37 L20 30 L9 37 L12 24 L2 16 L15 15 Z"
          fill="none"
          stroke={p.b}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
      <div className="absolute top-[12%] right-[16%] bottom-[12%] left-[17%] flex flex-col justify-center gap-[1cqw]">
        <Kicker text={kicker} style={{ color: p.b, fontFamily: HAND, letterSpacing: "0.06em" }} />
        <Title title={title} size={10.2} style={{ color: p.ink, fontFamily: HAND }} />
      </div>
      <Sticker s={s} className="right-[3%] bottom-[6%] h-[34%]" rotate={8} />
    </Frame>
  );
}

const DRAW = {
  tape: Tape,
  pinned: Pinned,
  paper: Paper,
  cork: Cork,
  pins: Pins,
  quote: Quote,
  squiggle: Squiggle,
  waves: Waves,
  seal: Seal,
  ribbon: Ribbon,
  pill: Pill,
  origami: Origami,
  sticky: Sticky,
  confetti: Confetti,
  notebook: Notebook,
} as const;

export function TemplateBanner({ spec, title }: { spec: BannerSpec; title: string }) {
  const { t } = useTranslation();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const T = DRAW[spec.t];
  return (
    <T
      title={title.trim() || "LibraryPro"}
      kicker={spec.k === "none" ? "" : t(`bnr.k.${spec.k}`)}
      p={PALETTES[spec.c]}
      s={spec.s}
      uid={`lp${uid}`}
    />
  );
}
