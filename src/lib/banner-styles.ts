/** 27 Dec: announcement banner templates (drawn in src/components/layout/AnnouncementBanner.tsx). */
export const BANNERS = ["classic", "bold", "collage", "offer", "doodle", "plane"] as const;
export type BannerStyle = (typeof BANNERS)[number];

export function isBanner(v: unknown): v is BannerStyle {
  return typeof v === "string" && (BANNERS as readonly string[]).includes(v);
}
