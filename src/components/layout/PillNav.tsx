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
      className={cn(
        "flex h-full min-w-11 flex-col items-center justify-center gap-1 transition-colors duration-200",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span className="relative">
        <item.icon
          className="size-6 transition-all duration-200"
          strokeWidth={1.75}
          fill={active ? "currentColor" : "none"}
          aria-hidden
        />
        {item.badge ? (
          <span
            data-testid="fees-badge"
            className="bg-destructive text-destructive-foreground absolute -top-1.5 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold"
          >
            {item.badge}
          </span>
        ) : null}
      </span>
      <span className={cn("text-[11px] leading-none", active ? "font-semibold" : "font-medium")}>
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
  return (
    <nav
      aria-label="Main"
      className={cn(
        "border-pill-border bg-card/85 shadow-pill fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[60] mx-auto grid h-[72px] max-w-md grid-cols-5 items-center rounded-full border px-2 backdrop-blur-xl",
        className,
      )}
    >
      {items.slice(0, 2).map((item) => (
        <Tab key={item.to} item={item} />
      ))}
      <div className="flex h-full items-center justify-center">
        <button
          type="button"
          aria-label={open ? t("actions.close") : t("actions.open")}
          aria-expanded={open}
          onClick={onToggle}
          className="bg-brand-gradient text-brand-foreground shadow-glow flex size-16 shrink-0 -translate-y-5 items-center justify-center rounded-full transition-transform duration-200 active:scale-95"
        >
          <Plus
            className={cn("size-7 transition-transform duration-200", open && "rotate-45")}
            strokeWidth={2.25}
            aria-hidden
          />
        </button>
      </div>
      {items.slice(2, 4).map((item) => (
        <Tab key={item.to} item={item} />
      ))}
    </nav>
  );
}
