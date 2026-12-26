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

export const PLACEHOLDERS = [
  "name",
  "library",
  "amount",
  "date",
  "seat",
  "upi",
  "rules",
  "wifi",
] as const;
export type MessageVars = Partial<Record<(typeof PLACEHOLDERS)[number], string>>;

export const TEMPLATE_MAX = 1500;

/** Templates saved for a branch (bad / missing data → none). */
export function readTemplates(seatColors: unknown): MessageTemplates {
  if (!seatColors || typeof seatColors !== "object") return {};
  const m = (seatColors as Record<string, unknown>)["messages"];
  if (!m || typeof m !== "object") return {};
  const out: MessageTemplates = {};
  for (const k of MESSAGE_KEYS) {
    const v = (m as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.slice(0, TEMPLATE_MAX);
  }
  return out;
}

/** New seat_colors value with these templates (empty ones removed, other keys kept). */
export function writeTemplates(seatColors: unknown, templates: MessageTemplates) {
  const base =
    seatColors && typeof seatColors === "object"
      ? { ...(seatColors as Record<string, unknown>) }
      : {};
  const messages: MessageTemplates = {};
  for (const k of MESSAGE_KEYS) {
    const v = (templates[k] ?? "").trim();
    if (v) messages[k] = v.slice(0, TEMPLATE_MAX);
  }
  return { ...base, messages };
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
