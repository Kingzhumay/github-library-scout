/**
 * Library's own WhatsApp messages (fee reminder, renewal, welcome, rules).
 * Each library writes its own text in Branch settings; empty = the app's default text.
 *
 * Stored in branches.seat_colors (a jsonb column from the first migration that the app
 * never used) under the key "messages", so no database change is needed. Other keys in
 * that column are kept as they are when saving.
 */

export const MESSAGE_KEYS = ["fee", "advance", "late", "renew", "welcome", "rules"] as const;
export type MessageKey = (typeof MESSAGE_KEYS)[number];
export type MessageTemplates = Partial<Record<MessageKey, string>>;

/** Placeholders the owner can type. Student ones change per student; the rest come from settings. */
export const STUDENT_PLACEHOLDERS = [
  "name",
  "mobile",
  "seat",
  "start",
  "date",
  "days_left",
  "amount",
  "fee",
  "due",
  "late_days",
  "late_fee",
  "total",
] as const;
export const LIBRARY_PLACEHOLDERS = [
  "library",
  "upi",
  "contact",
  "timing",
  "address",
  "rules",
  "wifi",
] as const;
export const PLACEHOLDERS = [...STUDENT_PLACEHOLDERS, ...LIBRARY_PLACEHOLDERS] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];
export type MessageVars = Partial<Record<Placeholder, string>>;

export const TEMPLATE_MAX = 1500;

/** Languages a message can be written in (separate from the app's own language). */
export const MSG_LANGS = ["en", "hi", "hinglish"] as const;
export type MsgLang = (typeof MSG_LANGS)[number];
export const isMsgLang = (v: unknown): v is MsgLang =>
  typeof v === "string" && (MSG_LANGS as readonly string[]).includes(v);

function cleanTemplates(m: unknown): MessageTemplates {
  if (!m || typeof m !== "object") return {};
  const out: MessageTemplates = {};
  for (const k of MESSAGE_KEYS) {
    const v = (m as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, TEMPLATE_MAX);
  }
  return out;
}

/**
 * Templates saved for a branch (bad / missing data → none).
 * With a language: that language's own text ("messagesByLang"), over any older text
 * saved before languages existed ("messages").
 */
export function readTemplates(seatColors: unknown, lang?: MsgLang): MessageTemplates {
  if (!seatColors || typeof seatColors !== "object") return {};
  const sc = seatColors as Record<string, unknown>;
  const legacy = cleanTemplates(sc["messages"]);
  if (!lang) return legacy;
  const byLang = sc["messagesByLang"];
  const own =
    byLang && typeof byLang === "object"
      ? cleanTemplates((byLang as Record<string, unknown>)[lang])
      : {};
  return { ...legacy, ...own };
}

/**
 * New seat_colors value with these templates (empty ones removed, other keys kept).
 * With a language the text is saved for that language only, and the older
 * language-less text is folded in and removed so it stops covering other languages.
 */
export function writeTemplates(seatColors: unknown, templates: MessageTemplates, lang?: MsgLang) {
  const base =
    seatColors && typeof seatColors === "object"
      ? { ...(seatColors as Record<string, unknown>) }
      : {};
  const messages: MessageTemplates = {};
  for (const k of MESSAGE_KEYS) {
    const v = (templates[k] ?? "").trim();
    if (v) messages[k] = v.slice(0, TEMPLATE_MAX);
  }
  if (!lang) return { ...base, messages };
  const prev =
    base["messagesByLang"] && typeof base["messagesByLang"] === "object"
      ? (base["messagesByLang"] as Record<string, unknown>)
      : {};
  const byLang: Record<string, MessageTemplates> = {};
  for (const l of MSG_LANGS) {
    const cur = cleanTemplates(prev[l]);
    if (Object.keys(cur).length) byLang[l] = cur;
  }
  byLang[lang] = messages;
  const out: Record<string, unknown> = { ...base, messagesByLang: byLang };
  delete out["messages"];
  return out;
}

/**
 * Fill {name}, {amount}… in a template. A line whose placeholders are all empty
 * (e.g. "UPI: {upi}" when the library has no UPI) is dropped instead of showing "UPI: ".
 * Unknown {words} stay as typed.
 */
export function fillTemplate(template: string, vars: MessageVars): string {
  const known = new Set<string>(PLACEHOLDERS);
  return template
    .split("\n")
    .flatMap((line) => {
      const used = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).filter((k) => known.has(k));
      if (used.length > 0 && used.every((k) => !(vars[k as keyof MessageVars] ?? "").trim()))
        return [];
      return [
        line.replace(/\{(\w+)\}/g, (all, k: string) =>
          known.has(k) ? (vars[k as keyof MessageVars] ?? "").trim() : all,
        ),
      ];
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The library's text for this message, else the default. */
export function messageText(
  key: MessageKey,
  templates: MessageTemplates,
  defaults: Record<MessageKey, string>,
  vars: MessageVars,
): string {
  return fillTemplate(templates[key] || defaults[key], vars);
}

/* ------------------------------------------------------------------ */
/* Library message details (late fee, contact, timing) — key "msgSettings" */

export type LateFeeMode = "once" | "day";
export type MessageSettings = {
  /** ₹ added for a late fee; 0 = no late fee. */
  lateFee: number;
  /** "once" = one fixed amount, "day" = amount × days late. */
  lateFeeMode: LateFeeMode;
  /** Library mobile / WhatsApp number shown in messages. */
  contact: string;
  /** Opening hours, e.g. "6 AM – 11 PM". */
  timing: string;
  /** Name shown in messages, e.g. "Success Library"; empty = the library's own name. */
  libraryName: string;
  /** Language messages start in; empty = the app's language. */
  lang: MsgLang | "";
};
export const DEFAULT_MESSAGE_SETTINGS: MessageSettings = {
  lateFee: 0,
  lateFeeMode: "once",
  contact: "",
  timing: "",
  libraryName: "",
  lang: "",
};
export const LATE_FEE_MAX = 100000;
export const SETTING_TEXT_MAX = 120;
export const LIBRARY_NAME_MAX = 60;

export function readMessageSettings(seatColors: unknown): MessageSettings {
  const raw =
    seatColors && typeof seatColors === "object"
      ? (seatColors as Record<string, unknown>)["msgSettings"]
      : null;
  if (!raw || typeof raw !== "object") return { ...DEFAULT_MESSAGE_SETTINGS };
  const r = raw as Partial<Record<keyof MessageSettings, unknown>>;
  const fee = Number(r.lateFee);
  return {
    lateFee: Number.isFinite(fee) ? Math.min(LATE_FEE_MAX, Math.max(0, Math.round(fee))) : 0,
    lateFeeMode: r.lateFeeMode === "day" ? "day" : "once",
    contact: typeof r.contact === "string" ? r.contact.trim().slice(0, SETTING_TEXT_MAX) : "",
    timing: typeof r.timing === "string" ? r.timing.trim().slice(0, SETTING_TEXT_MAX) : "",
    libraryName:
      typeof r.libraryName === "string" ? r.libraryName.trim().slice(0, LIBRARY_NAME_MAX) : "",
    lang: isMsgLang(r.lang) ? r.lang : "",
  };
}

export function writeMessageSettings(
  seatColors: unknown,
  settings: Omit<MessageSettings, "libraryName" | "lang"> &
    Partial<Pick<MessageSettings, "libraryName" | "lang">>,
) {
  const base =
    seatColors && typeof seatColors === "object"
      ? { ...(seatColors as Record<string, unknown>) }
      : {};
  const clean = readMessageSettings({ msgSettings: { ...readMessageSettings(base), ...settings } });
  return { ...base, msgSettings: clean };
}

/* ------------------------------------------------------------------ */
/* Owner's own message types — key "msgTypes" */

export type CustomMessageType = { id: string; name: string; text: string };
export const CUSTOM_TYPES_MAX = 20;
export const TYPE_NAME_MIN = 2;
export const TYPE_NAME_MAX = 40;

export function readCustomTypes(seatColors: unknown): CustomMessageType[] {
  const raw =
    seatColors && typeof seatColors === "object"
      ? (seatColors as Record<string, unknown>)["msgTypes"]
      : null;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomMessageType[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { id, name, text } = item as Record<string, unknown>;
    if (typeof id !== "string" || !/^[\w-]{1,40}$/.test(id) || seen.has(id)) continue;
    if (typeof name !== "string" || name.trim().length < TYPE_NAME_MIN) continue;
    if (typeof text !== "string" || !text.trim()) continue;
    seen.add(id);
    out.push({
      id,
      name: name.trim().slice(0, TYPE_NAME_MAX),
      text: text.trim().slice(0, TEMPLATE_MAX),
    });
    if (out.length >= CUSTOM_TYPES_MAX) break;
  }
  return out;
}

export function writeCustomTypes(seatColors: unknown, types: CustomMessageType[]) {
  const base =
    seatColors && typeof seatColors === "object"
      ? { ...(seatColors as Record<string, unknown>) }
      : {};
  return { ...base, msgTypes: readCustomTypes({ msgTypes: types }) };
}

/** Short random id for a new message type. */
export function newTypeId(): string {
  return `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Puts a placeholder at the cursor (or the end) of a text. Returns new text and cursor. */
export function insertAt(text: string, token: string, start?: number | null, end?: number | null) {
  const s = start ?? text.length;
  const e = end ?? s;
  const next = (text.slice(0, s) + token + text.slice(e)).slice(0, TEMPLATE_MAX);
  return { text: next, cursor: Math.min(next.length, s + token.length) };
}
