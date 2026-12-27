/** Build stamp set in vite.config.ts (date + short commit on Cloudflare builds); "dev" otherwise. */
declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ === "string" && __APP_VERSION__ ? __APP_VERSION__ : "dev";

/** Date shown on the Privacy and Terms pages. Change it whenever their text changes. */
export const POLICY_UPDATED = "27 Dec 2026";

/** The team that builds LibraryPro (footer credit). */
export const MAKER = {
  url: "https://pixeldomainlab.in",
  host: "pixeldomainlab.in",
  email: "info@pixeldomainlab.in",
  instagram: "https://www.instagram.com/pixeldomainlab/",
} as const;
