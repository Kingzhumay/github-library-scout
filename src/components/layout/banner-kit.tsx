import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Shared pieces for banner templates (no images, no web fonts: nothing to download). */
/** Title size that shrinks for long titles, in container-width units. */
export function titleSize(title: string, big: number): CSSProperties {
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

export const COND = "'Bebas Neue','Oswald','Arial Narrow',Impact,system-ui,sans-serif";

export function Frame({ children, className }: { children: ReactNode; className?: string }) {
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

export const Megaphone = ({ halftone }: { halftone?: boolean }) => (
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
