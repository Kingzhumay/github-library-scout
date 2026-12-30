/**
 * 30 Dec: welcome note for a new library owner. Saved as a normal announcement
 * (target "selected" = only this library), so it shows in the owner's
 * announcements bell. No push, no extra call on the owner side.
 */
export const WELCOME_DAYS = 30;

export function welcomeAnnouncement(
  orgId: string,
  ownerName: string,
  libraryName: string,
  now: Date = new Date(),
) {
  const name = ownerName.trim() || "Owner";
  const library = libraryName.trim() || "aapki library";
  return {
    title: "Welcome to LibraryPro 🙏",
    message: [
      `Namaste ${name} ji! "${library}" ab LibraryPro par ready hai.`,
      "1. Seats aur Shifts set karein.",
      "2. Students jodein aur fees lein.",
      "3. WhatsApp par reminder ek tap mein bhejein.",
      "Koi madad chahiye to Help se humein WhatsApp karein.",
    ]
      .join("\n")
      .slice(0, 1000),
    target: "selected" as const,
    org_ids: [orgId],
    pinned: true,
    expires_at: new Date(now.getTime() + WELCOME_DAYS * 86_400_000).toISOString(),
  };
}
