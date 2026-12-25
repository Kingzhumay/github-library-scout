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
        "flex h-full min-w-0 flex-col items-center justify-center gap-1 transition-colors duration-200",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "relative flex h-8 w-12 items-center justify-center rounded-full transition-colors duration-200",
          active && "bg-primary/12",
        )}
      >
        <item.icon className="size-[22px]" strokeWidth={active ? 2.1 : 1.75} aria-hidden />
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
          "max-w-full truncate text-[10.5px] leading-none tracking-tight",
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
  // Tabs share the bar equally; the "+" floats above it on the right so
  // nothing gets squeezed or cut off, whatever the number of tabs.
  return (
    <>
      <nav
        aria-label="Main"
        className={cn(
          "border-pill-border bg-card/90 shadow-pill fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-[60] mx-auto grid h-[68px] max-w-md items-center rounded-[26px] border px-1.5 backdrop-blur-xl",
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
        className="bg-brand-gradient text-brand-foreground shadow-glow fixed right-[max(1rem,calc(50%-14rem+0.25rem))] bottom-[calc(0.75rem+68px+0.875rem+env(safe-area-inset-bottom))] z-[61] flex size-14 items-center justify-center rounded-full transition-transform duration-200 active:scale-95"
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
