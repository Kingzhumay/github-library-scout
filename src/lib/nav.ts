import {
  Armchair,
  Building2,
  CalendarPlus,
  Home,
  IndianRupee,
  Layers,
  Megaphone,
  MessageCircle,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavPath =
  | "/app"
  | "/app/seats"
  | "/app/students"
  | "/app/fees"
  | "/admin"
  | "/admin/plans"
  | "/admin/announce"
  | "/admin/income";

export type NavItem = { to: NavPath; labelKey: string; icon: LucideIcon; badge?: number };
export type QuickAction = { labelKey: string; icon: LucideIcon };
export type Role = "owner" | "admin";

export const OWNER_TABS: readonly NavItem[] = [
  { to: "/app", labelKey: "nav.home", icon: Home },
  { to: "/app/seats", labelKey: "nav.seats", icon: Armchair },
  { to: "/app/students", labelKey: "nav.students", icon: Users },
  { to: "/app/fees", labelKey: "nav.fees", icon: Wallet },
];

export const ADMIN_TABS: readonly NavItem[] = [
  { to: "/admin", labelKey: "nav.libraries", icon: Building2 },
  { to: "/admin/plans", labelKey: "nav.plans", icon: Layers },
  { to: "/admin/announce", labelKey: "nav.announce", icon: Megaphone },
  { to: "/admin/income", labelKey: "nav.income", icon: IndianRupee },
];

export const OWNER_ACTIONS: readonly QuickAction[] = [
  { labelKey: "actions.addStudent", icon: UserPlus },
  { labelKey: "actions.collectFee", icon: Wallet },
  { labelKey: "actions.sendReminders", icon: MessageCircle },
  { labelKey: "actions.newBooking", icon: CalendarPlus },
];

export const ADMIN_ACTIONS: readonly QuickAction[] = [
  { labelKey: "actions.addLibrary", icon: Building2 },
];

/** Owner tabs with the live Fees badge (active bookings unpaid or expired). */
export function ownerTabs(feesBadge: number): NavItem[] {
  return OWNER_TABS.map((t) =>
    t.to === "/app/fees" && feesBadge > 0 ? { ...t, badge: feesBadge } : t,
  );
}

export function isActivePath(pathname: string, to: NavPath): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  return clean === to;
}
