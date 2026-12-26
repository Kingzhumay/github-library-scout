export const THEME_KEY = "lp-theme";
export const ACCENT_KEY = "lp-accent";
/** Platform default picked by the Super Admin, cached on this phone. */
export const DEFAULT_ACCENT_KEY = "lp-accent-default";
export const ACCENTS = ["orange", "teal", "blue", "green", "purple", "rose"] as const;
export type Accent = (typeof ACCENTS)[number];
/** Built-in default (the warm yellow-orange) until the Super Admin picks another. */
export const BUILTIN_ACCENT: Accent = "orange";

// Runs before paint so the saved or system theme applies without a flash.
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(d)document.documentElement.classList.add("dark");var a=localStorage.getItem("${ACCENT_KEY}")||localStorage.getItem("${DEFAULT_ACCENT_KEY}");if(a)document.documentElement.setAttribute("data-accent",a);}catch(e){}})();`;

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
