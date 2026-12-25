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
        "flex h-full min-w-0 flex-col items-center justify-center gap-1 transition-colors duration-200",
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
      <span
        className={cn(
          "max-w-full truncate px-0.5 text-[11px] leading-none",
          active ? "font-semibold" : "font-medium",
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
  // Middle "+" stays centred; with an odd number of tabs the extra one goes left.
  const split = Math.ceil(items.length / 2);
  const left = items.slice(0, split);
  const right = items.slice(split, 6);
  return (
    <nav
      aria-label="Main"
      className={cn(
        "border-pill-border bg-card/85 shadow-pill fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[60] mx-auto flex h-[72px] max-w-md items-center rounded-full border px-2 backdrop-blur-xl",
        className,
      )}
    >
      <div
        className="grid h-full flex-1"
        style={{ gridTemplateColumns: `repeat(${left.length}, minmax(0, 1fr))` }}
      >
        {left.map((item) => (
          <Tab key={item.to} item={item} />
        ))}
      </div>
      <div className="flex h-full w-[4.5rem] shrink-0 items-center justify-center">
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
      <div
        className="grid h-full flex-1"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, right.length)}, minmax(0, 1fr))` }}
      >
        {right.map((item) => (
          <Tab key={item.to} item={item} />
        ))}
      </div>
    </nav>
  );
}
