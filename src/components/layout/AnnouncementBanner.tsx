import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { BannerStyle } from "@/lib/banner-styles";

/**
 * 27 Dec: banner templates for announcements, drawn in code (SVG + CSS): no images to
 * download, sharp on every phone, same look for Super Admin preview and owner feed.
 * Styles follow the owner's reference pictures: grey "professional" channel banner,
 * bold gaming panel, red/black collage with a megaphone, yellow "Limited offer",
 * sketchy megaphone doodle, paper plane doodle.
 */

/** Title size that shrinks for long titles, in container-width units. */
function titleSize(title: string, big: number): CSSProperties {
  const n = Math.max(10, title.length);
  const size = Math.max(big * 0.42, big * Math.sqrt(10 / n));
  return {
    fontSize: `${size.toFixed(2)}cqw`,
    lineHeight: 1,
    display: "-webkit-box",
    WebkitLineClamp: 3,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
    overflowWrap: "anywhere",
  };
}

const COND = "'Bebas Neue','Oswald','Arial Narrow',Impact,system-ui,sans-serif";

function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative aspect-[3/1] w-full overflow-hidden rounded-2xl select-none",
        className,
      )}
      style={{ containerType: "inline-size" }}
      aria-hidden
    >
      {children}
    </div>
  );
}

const Megaphone = ({ halftone }: { halftone?: boolean }) => (
  <g>
    {halftone && (
      <defs>
        <pattern id="lp-dots" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.1" fill="#111" />
        </pattern>
      </defs>
    )}
    <path
      d="M20 40 L70 15 L70 85 L20 60 Z"
      fill={halftone ? "url(#lp-dots)" : "#fff"}
      stroke="#111"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <ellipse cx="70" cy="50" rx="9" ry="35" fill="#fff" stroke="#111" strokeWidth="3" />
    <ellipse cx="70" cy="50" rx="4" ry="14" fill="#111" />
    <rect x="8" y="40" width="14" height="20" rx="4" fill="#fff" stroke="#111" strokeWidth="3" />
    <path
      d="M28 62 L22 82 L32 84 L38 64"
      fill="#fff"
      stroke="#111"
      strokeWidth="3"
      strokeLinejoin="round"
    />
  </g>
);

function Classic({ title }: { title: string }) {
  return (
    <Frame className="bg-gradient-to-b from-zinc-100 to-zinc-300">
      <svg
        className="absolute inset-x-0 bottom-0 h-3/4 w-full opacity-15"
        viewBox="0 0 300 75"
        preserveAspectRatio="none"
      >
        <path
          d="M0 75 V40 h12 V20 h10 v20 h8 V30 h14 V10 h8 v30 h10 V25 h12 v50 h10 V35 h16 V15 h6 v20 h12 V30 h10 v45 h14 V20 h10 v30 h12 V5 h8 v40 h14 V28 h10 v47 h12 V35 h18 V18 h8 v57 Z"
          fill="#3f3f46"
        />
      </svg>
      {[
        ["8%", "70%"],
        ["88%", "18%"],
        ["94%", "75%"],
      ].map(([l, t], i) => (
        <span
          key={i}
          className="absolute text-zinc-400/60"
          style={{ left: l, top: t, fontSize: "5cqw" }}
        >
          ✕
        </span>
      ))}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-[17%] text-center">
        <span className="font-black text-zinc-700 uppercase" style={titleSize(title, 13)}>
          <span style={{ fontFamily: COND }}>{title}</span>
        </span>
      </div>
      <span
        className="absolute top-1/2 left-[3%] -translate-y-1/2 font-bold text-zinc-700 uppercase"
        style={{ fontSize: "2cqw" }}
      >
        ▶ News
      </span>
      <span
        className="absolute top-1/2 right-[3%] -translate-y-1/2 text-right font-bold text-zinc-700 uppercase"
        style={{ fontSize: "2cqw" }}
      >
        LibraryPro
      </span>
    </Frame>
  );
}

function Bold({ title }: { title: string }) {
  return (
    <Frame className="bg-violet-200">
      <div
        className="absolute inset-0 opacity-40"
        style={{
          backgroundImage: "repeating-linear-gradient(0deg,#fff 0 1px,transparent 1px 8px)",
        }}
      />
      <div className="absolute inset-[8%] rounded-[1.2cqw] bg-white/80 shadow-sm" />
      {[
        ["10%", "12%"],
        ["12%", "76%"],
        ["86%", "12%"],
        ["58%", "80%"],
      ].map(([l, t], i) => (
        <span
          key={i}
          className="absolute font-bold text-zinc-800"
          style={{ left: l, top: t, fontSize: "2.6cqw" }}
        >
          ✦✦
        </span>
      ))}
      <div className="absolute inset-0 flex items-center justify-center px-[14%] text-center">
        <span
          className="font-black text-zinc-900 uppercase italic"
          style={{
            ...titleSize(title, 15),
            fontFamily: COND,
            letterSpacing: "0.02em",
            transform: "skewX(-8deg)",
          }}
        >
          {title}
        </span>
      </div>
      <span
        className="absolute top-1/2 left-[2.5%] -translate-y-1/2 -rotate-90 rounded bg-zinc-900 px-[1cqw] font-black text-white"
        style={{ fontSize: "1.8cqw" }}
      >
        LIBRARY
      </span>
      <span
        className="absolute right-[10%] bottom-[11%] font-bold tracking-[0.4em] text-zinc-700"
        style={{ fontSize: "1.5cqw" }}
      >
        LIBRARYPRO
      </span>
    </Frame>
  );
}

function Collage({ title }: { title: string }) {
  return (
    <Frame className="bg-zinc-900">
      <div
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage: "repeating-linear-gradient(135deg,#fff 0 1px,transparent 1px 6px)",
        }}
      />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path
          d="M95 8 L300 4 L300 92 L250 88 L240 94 L180 86 L170 92 L120 84 L112 70 L100 66 L106 55 L92 48 L104 38 L90 28 L102 20 Z"
          fill="#d63c2c"
          stroke="#fff"
          strokeWidth="2"
          strokeLinejoin="bevel"
        />
        <path
          d="M110 92 q6 -8 12 0 t12 0 t12 0 t12 0 t12 0 t12 0"
          stroke="#fff"
          strokeWidth="1.5"
          fill="none"
        />
        {Array.from({ length: 14 }, (_, i) => (
          <rect
            key={i}
            x={262 + i * 2.2}
            y="70"
            width={i % 3 ? 0.9 : 1.6}
            height="14"
            fill="#111"
          />
        ))}
        <path d="M18 18 l4 -4 4 4 -4 6z M30 12 l3 -3 3 3 -3 5z" fill="#d63c2c" />
      </svg>
      <svg className="absolute bottom-[4%] left-[1%] h-[85%]" viewBox="0 0 100 100">
        <Megaphone halftone />
        <path
          d="M76 12 l4 -8 M84 20 l8 -5 M86 32 l9 -1"
          stroke="#d63c2c"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-y-0 right-[6%] left-[36%] flex items-center justify-center text-center">
        <span
          className="font-black text-white uppercase"
          style={{ ...titleSize(title, 11), fontFamily: COND }}
        >
          {title}
        </span>
      </div>
    </Frame>
  );
}

function Offer({ title }: { title: string }) {
  return (
    <Frame className="bg-yellow-400">
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path d="M38 24 L236 16 L246 80 L46 86 Z" fill="#1c1917" />
        {[
          [20, 30, 70],
          [250, 22, 290],
          [10, 70, 60],
          [240, 88, 295],
          [60, 94, 150],
        ].map(([x1, y, x2], i) => (
          <line
            key={i}
            x1={x1}
            y1={y}
            x2={x2}
            y2={y}
            stroke="#fff"
            strokeWidth="2"
            strokeLinecap="round"
          />
        ))}
      </svg>
      <svg className="absolute top-[4%] right-[4%] h-[62%]" viewBox="0 0 60 60">
        <circle cx="30" cy="34" r="22" fill="#fff" stroke="#1c1917" strokeWidth="5" />
        <rect x="25" y="4" width="10" height="6" rx="2" fill="#1c1917" />
        <path d="M30 34 V20 M30 34 L40 38" stroke="#1c1917" strokeWidth="4" strokeLinecap="round" />
        <path d="M8 14 l5 5 M52 14 l-5 5" stroke="#1c1917" strokeWidth="4" strokeLinecap="round" />
      </svg>
      <div className="absolute inset-y-0 right-[22%] left-[14%] flex items-center justify-center text-center">
        <span
          className="font-black text-yellow-300 uppercase"
          style={{ ...titleSize(title, 11), fontFamily: COND, transform: "rotate(-2deg)" }}
        >
          {title}
        </span>
      </div>
    </Frame>
  );
}

const sketch = {
  fill: "none",
  stroke: "#111",
  strokeWidth: 3,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function Doodle({ title }: { title: string }) {
  return (
    <Frame className="border-2 border-zinc-900 bg-white">
      <svg className="absolute top-[6%] left-[2%] h-[88%]" viewBox="0 0 110 100">
        <path d="M40 40 L85 18 L85 82 L40 60 Z" {...sketch} />
        <ellipse cx="85" cy="50" rx="10" ry="32" {...sketch} />
        <rect x="28" y="40" width="14" height="20" rx="4" {...sketch} />
        <path d="M48 64 L42 84 L52 86 L58 66" {...sketch} />
        <path
          d="M22 18 l6 10 -6 2 8 10 M10 48 l10 2 -2 6 12 0 M18 80 l8 -6 2 6 8 -8"
          {...sketch}
          strokeWidth={2.5}
        />
      </svg>
      <div className="absolute inset-y-0 right-[4%] left-[32%] flex items-center justify-center text-center">
        <span
          className="font-black text-zinc-900"
          style={{
            ...titleSize(title, 11),
            fontFamily: COND,
            transform: "rotate(-2deg)",
          }}
        >
          {title}
        </span>
      </div>
    </Frame>
  );
}

function Plane({ title }: { title: string }) {
  return (
    <Frame className="bg-gradient-to-br from-sky-50 to-white ring-1 ring-sky-200">
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 300 100"
        preserveAspectRatio="none"
      >
        <path
          d="M6 96 C80 99 150 94 215 58"
          fill="none"
          stroke="#0f172a"
          strokeWidth="1.6"
          strokeDasharray="4 4"
        />
      </svg>
      <svg className="absolute top-[6%] right-[3%] h-[60%]" viewBox="0 0 100 70">
        <path
          d="M4 10 L96 30 L40 40 Z M40 40 L52 64 L60 36 M40 40 L60 36"
          {...sketch}
          strokeWidth={2.5}
        />
        <path d="M70 52 q10 4 16 12 M78 48 q8 2 14 8" {...sketch} strokeWidth={2} />
      </svg>
      <div className="absolute top-[8%] right-[28%] bottom-[22%] left-[6%] flex items-center text-left">
        <span
          className="font-black text-slate-900"
          style={{ ...titleSize(title, 10), fontFamily: COND }}
        >
          {title}
        </span>
      </div>
    </Frame>
  );
}

export function AnnouncementBanner({ style, title }: { style: BannerStyle; title: string }) {
  const T = {
    classic: Classic,
    bold: Bold,
    collage: Collage,
    offer: Offer,
    doodle: Doodle,
    plane: Plane,
  }[style];
  return <T title={title.trim() || "LibraryPro"} />;
}
