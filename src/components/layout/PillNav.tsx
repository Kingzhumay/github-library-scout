import { Link, useLocation } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { isActivePath, type NavItem } from "@/lib/nav";
import { cn } from "@/lib/utils";

function Tab({ item }: { item: NavItem }) {
  const { t } = useTranslation();
  const pathname = useLocation({ select: (l) => l.pathname });
  const active = isActivePath(pathname, item.to);
  return (
    <Link
      to={item.to}
      activeOptions={{ exact: true }}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-[60px] min-w-0 flex-col items-center justify-center gap-1 transition-colors duration-200",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "relative flex h-8 w-12 items-center justify-center rounded-full transition-colors duration-200",
        )}
      >
        <item.icon className="size-6" strokeWidth={active ? 2.2 : 1.75} aria-hidden />
        {item.badge ? (
          <span
            data-testid="fees-badge"
            className="bg-destructive text-destructive-foreground absolute -top-1 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold"
          >
            {item.badge}
          </span>
        ) : null}
      </span>
      <span
        className={cn(
          "max-w-full truncate text-[11.5px] leading-none tracking-tight",
          active ? "font-bold" : "font-medium",
        )}
      >
        {t(item.labelKey)}
      </span>
    </Link>
  );
}

export function PillNav({
  items,
  open,
  onToggle,
  className,
}: {
  items: readonly NavItem[];
  open: boolean;
  onToggle: () => void;
  className?: string | undefined;
}) {
  const { t } = useTranslation();
  const keyboardOpen = useKeyboardOpen();
  if (keyboardOpen) return null;
  const tabs = items.filter((i) => !i.sidebarOnly);
  // Full-width flat bar; tabs share it equally. The "+" floats above it on the right so
  // nothing gets squeezed or cut off, whatever the number of tabs.
  return (
    <>
      <nav
        aria-label="Main"
        className={cn(
          "bg-card/95 fixed inset-x-0 bottom-0 z-[60] grid h-[calc(64px+env(safe-area-inset-bottom))] items-start border-t pt-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_rgb(0_0_0/0.05)] backdrop-blur-xl",
          className,
        )}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, tabs.length)}, minmax(0, 1fr))` }}
      >
        {tabs.map((item) => (
          <Tab key={item.to} item={item} />
        ))}
      </nav>
      <button
        type="button"
        aria-label={open ? t("actions.close") : t("actions.open")}
        aria-expanded={open}
        onClick={onToggle}
        className="bg-brand-gradient text-brand-foreground shadow-glow fixed right-[max(1rem,calc(50%-14rem+0.25rem))] bottom-[calc(64px+1rem+env(safe-area-inset-bottom))] z-[61] flex size-14 items-center justify-center rounded-full transition-transform duration-200 active:scale-95"
      >
        <Plus
          className={cn("size-7 transition-transform duration-200", open && "rotate-45")}
          strokeWidth={2.25}
          aria-hidden
        />
      </button>
    </>
  );
}
