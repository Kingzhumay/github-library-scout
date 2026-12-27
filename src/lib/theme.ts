export const THEME_KEY = "lp-theme";
export const ACCENT_KEY = "lp-accent";
/** Platform default picked by the Super Admin, cached on this phone. */
export const DEFAULT_ACCENT_KEY = "lp-accent-default";
/** Super Admin's default light / dark for everyone ("system" = follow the phone). */
export const DEFAULT_MODE_KEY = "lp-theme-default";
/** When this phone last followed the Super Admin's "make everyone use this" (ISO time). */
export const THEME_RESET_SEEN_KEY = "lp-theme-reset-seen";
export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export const isThemeMode = (m: unknown): m is ThemeMode =>
  typeof m === "string" && (THEME_MODES as readonly string[]).includes(m);
export const ACCENTS = ["orange", "teal", "blue", "green", "purple", "rose"] as const;
export type Accent = (typeof ACCENTS)[number];
/** Built-in default (the warm yellow-orange) until the Super Admin picks another. */
export const BUILTIN_ACCENT: Accent = "orange";

// Runs before paint so the saved or system theme applies without a flash.
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var m=localStorage.getItem("${DEFAULT_MODE_KEY}");if(!t&&(m==="light"||m==="dark"))t=m;var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(d)document.documentElement.classList.add("dark");var a=localStorage.getItem("${ACCENT_KEY}")||localStorage.getItem("${DEFAULT_ACCENT_KEY}");if(a)document.documentElement.setAttribute("data-accent",a);}catch(e){}})();`;

export function isAccent(a: unknown): a is Accent {
  return typeof a === "string" && (ACCENTS as readonly string[]).includes(a);
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function isDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

export function setDark(dark: boolean): void {
  document.documentElement.classList.toggle("dark", dark);
  try {
    localStorage.setItem(THEME_KEY, dark ? "dark" : "light");
  } catch {
    // storage unavailable: theme still applies for this visit
  }
}

export function getAccent(): Accent {
  const a = document.documentElement.getAttribute("data-accent");
  return isAccent(a) ? a : defaultAccent();
}

/** The platform default on this phone (Super Admin's pick, else built-in). */
export function defaultAccent(): Accent {
  const d = read(DEFAULT_ACCENT_KEY);
  return isAccent(d) ? d : BUILTIN_ACCENT;
}

/** True when this person picked their own colour (not following the default). */
export function hasOwnAccent(): boolean {
  return isAccent(read(ACCENT_KEY));
}

export function setAccent(accent: Accent): void {
  document.documentElement.setAttribute("data-accent", accent);
  try {
    localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    // storage unavailable: colour still applies for this visit
  }
}

/** Forget the personal pick and follow the platform default again. */
export function resetToDefaultAccent(): Accent {
  try {
    localStorage.removeItem(ACCENT_KEY);
  } catch {
    // ignore
  }
  const d = defaultAccent();
  document.documentElement.setAttribute("data-accent", d);
  return d;
}

/** Store the platform default; applies now unless the person picked their own colour. */
export function applyPlatformDefault(accent: Accent): void {
  try {
    localStorage.setItem(DEFAULT_ACCENT_KEY, accent);
  } catch {
    // ignore
  }
  if (!hasOwnAccent()) document.documentElement.setAttribute("data-accent", accent);
}

function systemDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

/** Light / dark this phone should show: own pick, else the platform default, else the phone's. */
export function wantedDark(): boolean {
  const own = read(THEME_KEY);
  if (own === "dark" || own === "light") return own === "dark";
  const def = read(DEFAULT_MODE_KEY);
  if (def === "dark" || def === "light") return def === "dark";
  return systemDark();
}

export function defaultMode(): ThemeMode {
  const d = read(DEFAULT_MODE_KEY);
  return isThemeMode(d) ? d : "system";
}

export type PlatformTheme = {
  accent: string | null;
  mode: string | null;
  /** ISO time of the Super Admin's last "make everyone use this". */
  resetAt: string | null;
};

/**
 * Applies the Super Admin's theme on this phone. Personal picks stay, unless the Super
 * Admin pressed "make everyone use this" after this phone last saw it.
 */
export function applyPlatformTheme(p: PlatformTheme): void {
  try {
    if (isAccent(p.accent)) localStorage.setItem(DEFAULT_ACCENT_KEY, p.accent);
    if (isThemeMode(p.mode)) localStorage.setItem(DEFAULT_MODE_KEY, p.mode);
    const seen = read(THEME_RESET_SEEN_KEY) ?? "";
    if (p.resetAt && p.resetAt > seen) {
      localStorage.removeItem(ACCENT_KEY);
      localStorage.removeItem(THEME_KEY);
      localStorage.setItem(THEME_RESET_SEEN_KEY, p.resetAt);
    }
  } catch {
    // storage unavailable: apply for this visit only
  }
  const own = read(ACCENT_KEY);
  const accent = isAccent(own) ? own : isAccent(p.accent) ? p.accent : defaultAccent();
  document.documentElement.setAttribute("data-accent", accent);
  document.documentElement.classList.toggle("dark", wantedDark());
}
