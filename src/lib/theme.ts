export const THEME_KEY = "lp-theme";
export const ACCENT_KEY = "lp-accent";
export const ACCENTS = ["teal", "orange", "blue", "green", "purple", "rose"] as const;
export type Accent = (typeof ACCENTS)[number];

// Runs before paint so the saved or system theme applies without a flash.
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t?t==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;if(d)document.documentElement.classList.add("dark");var a=localStorage.getItem("${ACCENT_KEY}");if(a)document.documentElement.setAttribute("data-accent",a);}catch(e){}})();`;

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
  return (ACCENTS as readonly string[]).includes(a ?? "") ? (a as Accent) : "teal";
}

export function setAccent(accent: Accent): void {
  document.documentElement.setAttribute("data-accent", accent);
  try {
    localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    // storage unavailable: colour still applies for this visit
  }
}
