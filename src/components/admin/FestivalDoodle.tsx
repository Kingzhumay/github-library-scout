import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { detectFestival, type Festival } from "@/lib/festival";
import { cn } from "@/lib/utils";

/**
 * 27 Dec: festival decorations for offer cards (Diwali diyas, Holi colours, fireworks …).
 * Pure inline SVG drawn in code: nothing to download, works offline, follows dark mode.
 * Place inside a `relative overflow-hidden` card.
 */

const THEME: Record<Festival, { emoji: string; colors: string[]; tint: string }> = {
  diwali: {
    emoji: "🪔",
    colors: ["#f59e0b", "#ea580c", "#facc15", "#dc2626"],
    tint: "from-amber-400/20",
  },
  holi: {
    emoji: "🎨",
    colors: ["#ec4899", "#22c55e", "#facc15", "#3b82f6", "#a855f7"],
    tint: "from-pink-400/20",
  },
  newyear: {
    emoji: "🎆",
    colors: ["#6366f1", "#f59e0b", "#ec4899", "#06b6d4"],
    tint: "from-indigo-400/20",
  },
  christmas: {
    emoji: "🎄",
    colors: ["#16a34a", "#dc2626", "#facc15", "#15803d"],
    tint: "from-emerald-400/20",
  },
  eid: {
    emoji: "🌙",
    colors: ["#0d9488", "#facc15", "#14b8a6", "#f59e0b"],
    tint: "from-teal-400/20",
  },
  rakhi: {
    emoji: "🧵",
    colors: ["#e11d48", "#f59e0b", "#facc15", "#db2777"],
    tint: "from-rose-400/20",
  },
  independence: {
    emoji: "🇮🇳",
    colors: ["#f97316", "#ffffff", "#16a34a", "#1e3a8a"],
    tint: "from-orange-400/20",
  },
  republic: {
    emoji: "🇮🇳",
    colors: ["#f97316", "#ffffff", "#16a34a", "#1e3a8a"],
    tint: "from-orange-400/20",
  },
  navratri: {
    emoji: "🪘",
    colors: ["#dc2626", "#f59e0b", "#a21caf", "#16a34a"],
    tint: "from-red-400/20",
  },
  ganesh: {
    emoji: "🌼",
    colors: ["#f97316", "#facc15", "#dc2626", "#16a34a"],
    tint: "from-orange-400/20",
  },
  sankranti: {
    emoji: "🪁",
    colors: ["#0ea5e9", "#f43f5e", "#facc15", "#22c55e"],
    tint: "from-sky-400/20",
  },
};

/** A row of little flags / marigold triangles across the top edge (toran). */
function Toran({ colors }: { colors: string[] }) {
  const n = 18;
  return (
    <svg
      className="absolute inset-x-0 top-0 h-4 w-full"
      viewBox="0 0 180 16"
      preserveAspectRatio="none"
    >
      <path d="M0 2 Q90 9 180 2" stroke={colors[0]} strokeWidth="1" fill="none" opacity=".7" />
      {Array.from({ length: n }, (_, i) => {
        const x = 5 + i * 10;
        const y = 2 + 7 * (1 - ((x - 90) / 90) ** 2) * 0.6;
        return (
          <path
            key={i}
            d={`M${x - 4} ${y} L${x + 4} ${y} L${x} ${y + 8} Z`}
            fill={colors[i % colors.length]}
            opacity=".9"
          />
        );
      })}
    </svg>
  );
}

function Diya({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-14 0 Q0 16 14 0 Z" fill="#b45309" />
      <path d="M-14 0 Q0 6 14 0" fill="#f59e0b" />
      <path d="M0 -3 Q-5 -12 0 -20 Q5 -12 0 -3 Z" fill="#facc15">
        <animate attributeName="opacity" values="1;.7;1" dur="1.4s" repeatCount="indefinite" />
      </path>
      <path d="M0 -5 Q-2 -10 0 -14 Q2 -10 0 -5 Z" fill="#ea580c" />
    </g>
  );
}

function Burst({ x, y, r, color }: { x: number; y: number; r: number; color: string }) {
  return (
    <g stroke={color} strokeWidth="2" strokeLinecap="round">
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        return (
          <line
            key={i}
            x1={x + Math.cos(a) * r * 0.35}
            y1={y + Math.sin(a) * r * 0.35}
            x2={x + Math.cos(a) * r}
            y2={y + Math.sin(a) * r}
          />
        );
      })}
    </g>
  );
}

function Corner({ festival }: { festival: Festival }) {
  const c = THEME[festival].colors;
  let art: ReactNode;
  switch (festival) {
    case "diwali":
      art = (
        <>
          <Diya x={70} y={70} s={1.3} />
          <Diya x={38} y={86} />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <circle
              key={i}
              cx={70 + Math.cos(i * 0.785) * 30}
              cy={70 + Math.sin(i * 0.785) * 30}
              r="2.5"
              fill={c[i % 4]}
              opacity=".7"
            />
          ))}
        </>
      );
      break;
    case "holi":
      art = (
        <>
          <circle cx="70" cy="40" r="22" fill={c[0]} opacity=".55" />
          <circle cx="45" cy="70" r="16" fill={c[1]} opacity=".55" />
          <circle cx="80" cy="80" r="14" fill={c[2]} opacity=".6" />
          <circle cx="40" cy="30" r="9" fill={c[3]} opacity=".55" />
          <circle cx="92" cy="58" r="7" fill={c[4]} opacity=".6" />
        </>
      );
      break;
    case "newyear":
      art = (
        <>
          <Burst x={70} y={35} r={22} color={c[0]!} />
          <Burst x={40} y={70} r={15} color={c[1]!} />
          <Burst x={88} y={78} r={11} color={c[2]!} />
        </>
      );
      break;
    case "christmas":
      art = (
        <>
          <path d="M70 20 L95 85 L45 85 Z" fill={c[0]} opacity=".85" />
          <rect x="65" y="85" width="10" height="10" fill="#92400e" />
          <path d="M70 12 l3 6 6 1 -4.5 4 1 6 -5.5 -3 -5.5 3 1 -6 -4.5 -4 6 -1z" fill={c[2]} />
          {[
            [62, 50],
            [78, 62],
            [58, 74],
            [84, 78],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="3" fill={c[1]} />
          ))}
        </>
      );
      break;
    case "eid":
      art = (
        <>
          <path d="M80 20 A30 30 0 1 0 80 80 A24 24 0 1 1 80 20 Z" fill={c[1]} opacity=".85" />
          <path
            d="M88 40 l2.5 5 5.5 .8 -4 3.8 1 5.4 -5 -2.6 -5 2.6 1 -5.4 -4 -3.8 5.5 -.8z"
            fill={c[3]}
          />
          <line x1="35" y1="10" x2="35" y2="40" stroke={c[0]} strokeWidth="1.5" />
          <path d="M27 40 h16 l-3 22 h-10 z" fill={c[0]} opacity=".85" />
          <circle cx="35" cy="51" r="3" fill={c[1]} />
        </>
      );
      break;
    case "rakhi":
      art = (
        <>
          <path d="M0 62 Q50 52 110 62" stroke={c[0]} strokeWidth="3" fill="none" />
          {Array.from({ length: 8 }, (_, i) => (
            <ellipse
              key={i}
              cx="62"
              cy="58"
              rx="16"
              ry="6"
              fill={c[i % 2 ? 1 : 3]}
              transform={`rotate(${i * 22.5} 62 58)`}
              opacity=".85"
            />
          ))}
          <circle cx="62" cy="58" r="7" fill={c[2]} />
        </>
      );
      break;
    case "independence":
    case "republic":
      art = (
        <>
          <path d="M10 30 Q55 15 110 30 V44 Q55 29 10 44 Z" fill="#f97316" opacity=".85" />
          <path d="M10 44 Q55 29 110 44 V58 Q55 43 10 58 Z" fill="#f8fafc" opacity=".9" />
          <path d="M10 58 Q55 43 110 58 V72 Q55 57 10 72 Z" fill="#16a34a" opacity=".85" />
          <circle cx="60" cy="50" r="6" fill="none" stroke="#1e3a8a" strokeWidth="1.5" />
        </>
      );
      break;
    case "navratri":
      art = (
        <>
          <rect
            x="40"
            y="20"
            width="6"
            height="70"
            rx="3"
            fill={c[0]}
            transform="rotate(-30 43 55)"
          />
          <rect
            x="70"
            y="20"
            width="6"
            height="70"
            rx="3"
            fill={c[1]}
            transform="rotate(30 73 55)"
          />
          {[0, 1, 2, 3, 4].map((i) => (
            <circle key={i} cx={30 + i * 14} cy={92} r="3" fill={c[i % 4]} />
          ))}
        </>
      );
      break;
    case "ganesh":
      art = (
        <>
          {Array.from({ length: 6 }, (_, i) => (
            <g key={i} transform={`translate(${25 + i * 14} ${30 + Math.sin(i) * 8})`}>
              {Array.from({ length: 6 }, (_, j) => (
                <circle
                  key={j}
                  cx={Math.cos(j) * 4}
                  cy={Math.sin(j) * 4}
                  r="4"
                  fill={c[i % 2]}
                  opacity=".9"
                />
              ))}
            </g>
          ))}
          <path d="M55 85 Q70 55 85 85 Z" fill={c[0]} opacity=".8" />
        </>
      );
      break;
    case "sankranti":
      art = (
        <>
          <path d="M70 15 L92 40 L70 65 L48 40 Z" fill={c[1]} opacity=".85" />
          <path d="M70 15 V65 M48 40 H92" stroke="#fff" strokeWidth="1" opacity=".7" />
          <path d="M70 65 Q60 85 40 95" stroke={c[0]} strokeWidth="1.5" fill="none" />
          <path d="M35 45 L45 55 L35 65 L25 55 Z" fill={c[2]} opacity=".85" />
        </>
      );
      break;
  }
  return (
    <svg className="absolute -right-2 -bottom-2 size-28 opacity-80" viewBox="0 0 110 110">
      {art}
    </svg>
  );
}

/** Decorations layer for an offer card. Renders nothing when no festival is found. */
export function FestivalDoodle({ name, startDate }: { name: string; startDate?: string | null }) {
  const festival = detectFestival(name, startDate);
  if (!festival) return null;
  const th = THEME[festival];
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]"
    >
      <div className={cn("absolute inset-0 bg-gradient-to-br to-transparent", th.tint)} />
      <Toran colors={th.colors} />
      <Corner festival={festival} />
    </div>
  );
}

/** Small chip like "🪔 Diwali" for the card title row. */
export function FestivalChip({ name, startDate }: { name: string; startDate?: string | null }) {
  const { t } = useTranslation();
  const festival = detectFestival(name, startDate);
  if (!festival) return null;
  return (
    <span className="bg-background/70 relative inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold backdrop-blur">
      <span aria-hidden>{THEME[festival].emoji}</span>
      {t(`sa27.festival.${festival}`)}
    </span>
  );
}
