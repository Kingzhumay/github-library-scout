import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

export const LANGUAGE_KEY = "lp-lang";

export const LANGUAGES = [
  { code: "en", label: "English", short: "EN", htmlLang: "en" },
  { code: "hi", label: "हिन्दी", short: "हिं", htmlLang: "hi" },
  { code: "hinglish", label: "Hinglish", short: "Hinglish", htmlLang: "hi-Latn" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    hi: { translation: hi },
    hinglish: { translation: hinglish },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

function isLanguage(value: string | null): value is LanguageCode {
  return LANGUAGES.some((l) => l.code === value);
}

export function setLanguage(code: LanguageCode): void {
  void i18n.changeLanguage(code);
  const meta = LANGUAGES.find((l) => l.code === code);
  if (meta) document.documentElement.lang = meta.htmlLang;
  try {
    localStorage.setItem(LANGUAGE_KEY, code);
  } catch {
    // storage unavailable: language still applies for this visit
  }
}

/** Applies the saved language after hydration, so server and first client render match. */
export function restoreLanguage(): void {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (isLanguage(saved) && saved !== i18n.language) setLanguage(saved);
  } catch {
    // ignore
  }
}

export default i18n;
