import type { Tone } from "@/lib/sounds";

/**
 * 27 Dec: what to refresh (and which tone to play) when a row changes in the database.
 * Pure so it can be tested; src/lib/live-sync.ts does the listening.
 */
export type Change = {
  table: string;
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: Record<string, unknown>;
  old: Record<string, unknown>;
};

/** React Query key prefixes to refresh for a change. */
export function keysFor(table: string, admin: boolean): string[][] {
  if (admin) {
    switch (table) {
      case "organizations":
        return [["libraries"], ["income"], ["admin-referrals"]];
      case "payment_requests":
        return [["payment-requests"], ["libraries"], ["income"]];
      case "plan_history":
        return [["income"], ["libraries"]];
      default:
        return [["libraries", "activity"]];
    }
  }
  switch (table) {
    case "organizations":
      return [["my-org"], ["subscription-org"], ["pay-dialog-org"], ["home"]];
    case "payment_requests":
      return [["subscription-pay"], ["payment-requests"], ["my-org"], ["referral-available"]];
    case "plan_history":
      return [["my-org"], ["subscription-org"]];
    case "students":
      return [["students"], ["home"], ["analytics"], ["dues"]];
    case "bookings":
      return [["bookings"], ["seats"], ["home"], ["dues"], ["analytics"], ["students"]];
    case "payments":
      return [["payments"], ["home"], ["dues"], ["analytics"], ["bookings"]];
    case "expenses":
      return [["expenses"], ["home"], ["analytics"]];
    case "announcements":
      return [["announcements"]];
    case "waitlist":
      return [["waitlist"]];
    default:
      return [];
  }
}

/** Which tone (if any) a change should ring on this device. */
export function toneFor(c: Change, admin: boolean): Tone | null {
  if (admin) {
    if (c.table === "payment_requests" && c.eventType === "INSERT") return "payment";
    if (
      c.table === "payment_requests" &&
      c.eventType === "UPDATE" &&
      c.new["status"] === "verified" &&
      c.old["status"] !== "verified"
    )
      return "accepted";
    if (c.table === "organizations" && c.eventType === "INSERT" && !!c.new["referred_by"])
      return "referral";
    return null;
  }
  if (c.table === "payments" && c.eventType === "INSERT") return "payment";
  if (c.table === "payment_requests" && c.eventType === "UPDATE" && c.new["status"] === "verified")
    return "accepted";
  return null;
}
