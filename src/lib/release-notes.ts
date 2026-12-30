/**
 * 27 Dec: "What's new" updates for library owners.
 *
 * RULE FOR EVERY FUTURE CHANGE: when a feature, improvement or fix ships that owners or
 * staff can see, add ONE entry at the top of RELEASES (newest first, unique id). Nothing is
 * sent automatically: the Super Admin sees it on Announce → "Updates waiting for approval",
 * can edit the text, pick plans, then Publish (or Skip). Super Admin-only changes do not
 * belong here.
 */

export const HIGHLIGHT_TYPES = ["new", "improved", "fixed"] as const;
export type HighlightType = (typeof HIGHLIGHT_TYPES)[number];

export type Highlight = {
  type: HighlightType;
  /** One emoji shown in front of the line. */
  emoji: string;
  /** Short bold part, max 60 chars. */
  title: string;
  /** One plain sentence, max 200 chars. */
  text: string;
};

export type Release = {
  /** Unique, never reused: "YYYY-MM-DD-short-name". */
  id: string;
  /** IST date the change went live. */
  date: string;
  title: string;
  /** One-line intro under the title. */
  summary: string;
  highlights: Highlight[];
};

export const DEFAULT_EMOJI: Record<HighlightType, string> = {
  new: "✨",
  improved: "⚡",
  fixed: "🛠️",
};

export const MAX_HIGHLIGHTS = 12;
export const HIGHLIGHT_TITLE_MAX = 60;
export const HIGHLIGHT_TEXT_MAX = 200;

export const RELEASES: Release[] = [
  {
    id: "2026-12-30-faster-app",
    date: "2026-12-30",
    title: "LibraryPro update: faster app, Refresh & offline label",
    summary: "Lists open faster, use less internet, and you always know how fresh your data is.",
    highlights: [
      {
        type: "improved",
        emoji: "⚡",
        title: "Faster lists",
        text: "Students, fees and other lists are kept on your phone and only download again when something changed.",
      },
      {
        type: "new",
        emoji: "🔄",
        title: "Refresh button",
        text: "Tap the round Refresh button in the header, or pull down at the top of any screen, to get the newest data.",
      },
      {
        type: "new",
        emoji: "📴",
        title: "Offline label",
        text: 'No internet? A bar shows "Offline" with the time your data was last updated.',
      },
      {
        type: "improved",
        emoji: "📇",
        title: "Cleaner student cards",
        text: "Each student card has Call and a ⋮ menu for View, Edit and Move to bin.",
      },
      {
        type: "improved",
        emoji: "🏷️",
        title: "Library name in header",
        text: "Your library name now fits in the header on small phones.",
      },
      {
        type: "improved",
        emoji: "📦",
        title: "Plan details",
        text: "Subscription → Choose a plan shows what each plan includes: seats, branches, shifts and features.",
      },
    ],
  },
  {
    id: "2026-12-27-owner-tools",
    date: "2026-12-27",
    title: "LibraryPro update: daily dues, waiting list & offline fees",
    summary: "New tools to collect fees faster and keep every seat filled.",
    highlights: [
      {
        type: "new",
        emoji: "📋",
        title: "Today's dues list",
        text: "Home shows who has to pay today and the total ₹, with a one-tap WhatsApp reminder for each student.",
      },
      {
        type: "new",
        emoji: "🪑",
        title: "Waiting list",
        text: "Add students to the waiting list from Seats. When a seat is free you get a card with a ready WhatsApp message.",
      },
      {
        type: "new",
        emoji: "📶",
        title: "Offline fee entry",
        text: "No internet? Fees are saved on the phone with a receipt and sent on their own when the net is back.",
      },
      {
        type: "new",
        emoji: "📊",
        title: "Monthly report image",
        text: "From the 1st to the 7th of every month, Home has your report ready to share on WhatsApp.",
      },
      {
        type: "improved",
        emoji: "⚡",
        title: "Always fresh data",
        text: "Screens refresh by themselves when something changes, so you never see old numbers.",
      },
      {
        type: "improved",
        emoji: "🔔",
        title: "Sounds for payments",
        text: "A short tone plays when a payment comes in. Turn it off any time from the account menu.",
      },
    ],
  },
];

export function isHighlightType(v: unknown): v is HighlightType {
  return typeof v === "string" && (HIGHLIGHT_TYPES as readonly string[]).includes(v);
}

/** Clean highlights from the database or the form: drops broken / empty lines. */
export function parseHighlights(raw: unknown): Highlight[] {
  if (!Array.isArray(raw)) return [];
  const out: Highlight[] = [];
  for (const h of raw) {
    if (!h || typeof h !== "object") continue;
    const r = h as { type?: unknown; title?: unknown; text?: unknown; emoji?: unknown };
    const type = isHighlightType(r.type) ? r.type : "new";
    const title = typeof r.title === "string" ? r.title.trim().slice(0, HIGHLIGHT_TITLE_MAX) : "";
    const text = typeof r.text === "string" ? r.text.trim().slice(0, HIGHLIGHT_TEXT_MAX) : "";
    if (!title && !text) continue;
    const emoji =
      typeof r.emoji === "string" && r.emoji.trim()
        ? [...r.emoji.trim()].slice(0, 4).join("")
        : DEFAULT_EMOJI[type];
    out.push({ type, emoji, title, text });
    if (out.length >= MAX_HIGHLIGHTS) break;
  }
  return out;
}

/** Releases the Super Admin has not published or skipped yet, newest first. */
export function pendingReleases(releases: Release[], handledIds: Iterable<string>): Release[] {
  const done = new Set(handledIds);
  return releases.filter((r) => !done.has(r.id)).sort((a, b) => b.date.localeCompare(a.date));
}

/** Highlights grouped in a fixed order (new → improved → fixed), keeping order inside a group. */
export function groupHighlights(list: Highlight[]): { type: HighlightType; items: Highlight[] }[] {
  return HIGHLIGHT_TYPES.map((type) => ({
    type,
    items: list.filter((h) => h.type === type),
  })).filter((g) => g.items.length > 0);
}

/**
 * Plain text version stored in announcements.message, so the update still reads well
 * anywhere highlights are not drawn (old app version, backup file).
 */
export function updatePlainText(summary: string, list: Highlight[]): string {
  const lines = list.map((h) => `${h.emoji} ${h.title}${h.title && h.text ? ": " : ""}${h.text}`);
  return [summary.trim(), ...lines].filter(Boolean).join("\n").slice(0, 1000);
}

export type UpdateFormError = "title" | "highlights" | "highlightEmpty" | null;

export function validateUpdate(title: string, list: Highlight[]): UpdateFormError {
  if (title.trim().length < 2) return "title";
  if (list.length === 0) return "highlights";
  if (list.some((h) => !h.title.trim())) return "highlightEmpty";
  return null;
}

/** Plan targeting: empty list = every plan (also plans made later). */
export function reachesPlan(planIds: string[] | null | undefined, planId: string | null): boolean {
  if (!planIds || planIds.length === 0) return true;
  return !!planId && planIds.includes(planId);
}

/** Summary line back from announcements.message (first line, unless it is a highlight line). */
export function summaryFromMessage(message: string, list: Highlight[]): string {
  const first = (message ?? "").split("\n")[0]?.trim() ?? "";
  if (!first) return "";
  const h = list[0];
  if (h && first.startsWith(`${h.emoji} ${h.title}`)) return "";
  return first;
}
