/**
 * Announcement banners, all drawn in code (SVG + CSS, system fonts): no images, no web
 * fonts, nothing stored in Supabase Storage, so they cost no extra loading.
 *
 * announcements.banner holds either an old template name ("classic") or a short spec
 * "t=tape;c=sun;s=mega;k=important" (template, colours, sticker, small top word).
 */

/** 27 Dec, first set (drawn in AnnouncementBanner.tsx). */
export const BANNERS = ["classic", "bold", "collage", "offer", "doodle", "plane"] as const;
export type LegacyBanner = (typeof BANNERS)[number];

/** 27 Dec, customisable set (drawn in BannerTemplates.tsx). */
export const TEMPLATES = [
  "tape",
  "pinned",
  "paper",
  "cork",
  "pins",
  "quote",
  "squiggle",
  "waves",
  "seal",
  "ribbon",
  "pill",
  "origami",
  "sticky",
  "confetti",
  "notebook",
] as const;
export type Template = (typeof TEMPLATES)[number];

export type Palette = { a: string; b: string; ink: string; soft: string; paper: string };
export const PALETTES = {
  sun: { a: "#FFC21A", b: "#FF8A00", ink: "#141414", soft: "#FFF3D1", paper: "#FFFFFF" },
  flame: { a: "#FF6A1A", b: "#D9340E", ink: "#1A1A1A", soft: "#FFE6D6", paper: "#FFFFFF" },
  ocean: { a: "#3FA9F5", b: "#1E5FA8", ink: "#10243E", soft: "#DDEFFF", paper: "#FFFFFF" },
  mint: { a: "#1FB89A", b: "#0E7C6B", ink: "#0B2B26", soft: "#D7F5EE", paper: "#FFFFFF" },
  rose: { a: "#F2387C", b: "#A8174F", ink: "#2A0D18", soft: "#FFE1EC", paper: "#FFFFFF" },
  forest: { a: "#3E7D4A", b: "#173F22", ink: "#12301A", soft: "#E8E2D2", paper: "#F6F2E7" },
  night: { a: "#8B6CFF", b: "#2A1F5C", ink: "#1A1240", soft: "#ECE8FF", paper: "#FFFFFF" },
} satisfies Record<string, Palette>;
export type PaletteKey = keyof typeof PALETTES;
export const PALETTE_KEYS = Object.keys(PALETTES) as PaletteKey[];

/** Stickers: "mega" is drawn in SVG; the rest are system emoji in a die-cut sticker. */
export const STICKERS = {
  none: "",
  mega: "📢",
  books: "📚",
  party: "🎉",
  fire: "🔥",
  star: "⭐",
  gift: "🎁",
  bell: "🔔",
  rocket: "🚀",
  clock: "⏰",
  hundred: "💯",
  heart: "❤️",
  trophy: "🏆",
  diya: "🪔",
} as const;
export type StickerKey = keyof typeof STICKERS;
export const STICKER_KEYS = Object.keys(STICKERS) as StickerKey[];

/** Small word above the title (translated: bnr.k.<key>). */
export const KICKERS = [
  "none",
  "new",
  "important",
  "offer",
  "welcome",
  "soon",
  "update",
  "holiday",
  "reminder",
  "congrats",
] as const;
export type KickerKey = (typeof KICKERS)[number];

export type BannerSpec = { t: Template; c: PaletteKey; s: StickerKey; k: KickerKey };

/** Each template's starting look; the Super Admin can change any part. */
export const TEMPLATE_DEFAULTS: Record<Template, Omit<BannerSpec, "t">> = {
  tape: { c: "sun", s: "mega", k: "important" },
  pinned: { c: "flame", s: "none", k: "important" },
  paper: { c: "forest", s: "none", k: "welcome" },
  cork: { c: "ocean", s: "books", k: "reminder" },
  pins: { c: "sun", s: "star", k: "new" },
  quote: { c: "sun", s: "none", k: "none" },
  squiggle: { c: "sun", s: "party", k: "update" },
  waves: { c: "flame", s: "none", k: "new" },
  seal: { c: "rose", s: "none", k: "offer" },
  ribbon: { c: "sun", s: "fire", k: "offer" },
  pill: { c: "mint", s: "none", k: "new" },
  origami: { c: "rose", s: "gift", k: "offer" },
  sticky: { c: "sun", s: "clock", k: "reminder" },
  confetti: { c: "night", s: "trophy", k: "congrats" },
  notebook: { c: "ocean", s: "books", k: "soon" },
};

const has = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

export function isLegacyBanner(v: unknown): v is LegacyBanner {
  return has(BANNERS, v);
}

export function defaultSpec(t: Template): BannerSpec {
  return { t, ...TEMPLATE_DEFAULTS[t] };
}

/** "t=tape;c=sun;..." → spec. Unknown parts fall back to the template's default. */
export function parseSpec(v: unknown): BannerSpec | null {
  if (typeof v !== "string" || !v.startsWith("t=")) return null;
  const m = new Map(v.split(";").map((p) => p.split("=", 2) as [string, string | undefined]));
  const t = m.get("t");
  if (!has(TEMPLATES, t)) return null;
  const d = TEMPLATE_DEFAULTS[t];
  const c = m.get("c");
  const s = m.get("s");
  const k = m.get("k");
  return {
    t,
    c: has(PALETTE_KEYS, c) ? c : d.c,
    s: has(STICKER_KEYS, s) ? s : d.s,
    k: has(KICKERS, k) ? k : d.k,
  };
}

export function specToString(s: BannerSpec): string {
  return `t=${s.t};c=${s.c};s=${s.s};k=${s.k}`;
}

/** Any banner value the app can draw (old name or new spec). */
export function isBanner(v: unknown): v is string {
  return isLegacyBanner(v) || parseSpec(v) !== null;
}

/** Kept for older imports. */
export type BannerStyle = string;
