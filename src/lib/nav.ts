import {
  Armchair,
  BadgePercent,
  BarChart3,
  CreditCard,
  LayoutDashboard,
  LayoutGrid,
  Settings,
  Building2,
  CalendarPlus,
  Gift,
  Home,
  KeyRound,
  Layers,
  Megaphone,
  MessageCircle,
  Receipt,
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
  | "/app/analytics"
  | "/app/settings"
  | "/admin"
  | "/admin/plans"
  | "/admin/offers"
  | "/admin/payments"
  | "/admin/announce"
  | "/admin/income"
  | "/admin/referrals"
  | "/admin/expenses"
  | "/admin/logins"
  | "/admin/settings";

export type NavItem = {
  to: NavPath;
  labelKey: string;
  icon: LucideIcon;
  badge?: number;
  /** Laptop sidebar only; on the phone it's in the account menu (keeps the bottom bar roomy). */
  sidebarOnly?: boolean;
};
export type QuickAction = { labelKey: string; icon: LucideIcon };
export type Role = "owner" | "admin";

export const OWNER_TABS: readonly NavItem[] = [
  { to: "/app", labelKey: "nav.home", icon: LayoutDashboard },
  { to: "/app/students", labelKey: "nav.students", icon: Users },
  { to: "/app/seats", labelKey: "nav.seats", icon: LayoutGrid },
  { to: "/app/fees", labelKey: "nav.payments", icon: CreditCard },
  { to: "/app/analytics", labelKey: "nav.analytics", icon: BarChart3 },
  { to: "/app/settings", labelKey: "nav.settings", icon: Settings },
];

export const ADMIN_TABS: readonly NavItem[] = [
  { to: "/admin", labelKey: "nav.libraries", icon: Building2 },
  { to: "/admin/payments", labelKey: "nav.payments", icon: Receipt },
  { to: "/admin/plans", labelKey: "nav.plans", icon: Layers },
  { to: "/admin/offers", labelKey: "nav.offers", icon: BadgePercent, sidebarOnly: true },
  { to: "/admin/announce", labelKey: "nav.announce", icon: Megaphone },
  { to: "/admin/income", labelKey: "nav.analytics", icon: BarChart3 },
  { to: "/admin/expenses", labelKey: "menu.expenses", icon: Receipt, sidebarOnly: true },
  { to: "/admin/logins", labelKey: "nav.logins", icon: KeyRound, sidebarOnly: true },
  { to: "/admin/referrals", labelKey: "nav.referrals", icon: Gift, sidebarOnly: true },
  { to: "/admin/settings", labelKey: "nav.settings", icon: Settings },
];

/** Super Admin tabs with the pending owner payments badge on Payments. */
export function adminTabs(pendingPayments: number): NavItem[] {
  return ADMIN_TABS.map((t) =>
    t.to === "/admin/payments" && pendingPayments > 0 ? { ...t, badge: pendingPayments } : t,
  );
}

export const OWNER_ACTIONS: readonly QuickAction[] = [
  { labelKey: "actions.addStudent", icon: UserPlus },
  { labelKey: "actions.collectFee", icon: Wallet },
  { labelKey: "actions.sendReminders", icon: MessageCircle },
  { labelKey: "actions.newBooking", icon: CalendarPlus },
];

export const ADMIN_ACTIONS: readonly QuickAction[] = [
  { labelKey: "actions.addLibrary", icon: Building2 },
];

/**
 * Owner/staff tabs with the live Fees badge (active bookings unpaid or expired).
 * Staff only see Fees / Analytics when their permissions allow it.
 */
export function ownerTabs(
  feesBadge: number,
  allow: { fees?: boolean; analytics?: boolean; seats?: boolean } = {},
): NavItem[] {
  return OWNER_TABS.filter(
    (t) =>
      !(t.to === "/app/fees" && allow.fees === false) &&
      !(t.to === "/app/analytics" && allow.analytics === false) &&
      !(t.to === "/app/seats" && allow.seats === false),
  ).map((t) => (t.to === "/app/fees" && feesBadge > 0 ? { ...t, badge: feesBadge } : t));
}

export function isActivePath(pathname: string, to: NavPath): boolean {
  const clean = pathname.replace(/\/+$/, "") || "/";
  return clean === to;
}
