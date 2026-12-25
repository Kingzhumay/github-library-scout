import { Link } from "@tanstack/react-router";
import { Globe, Instagram, Mail, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { APP_VERSION, MAKER } from "@/lib/app-info";
import { whatsappUrl } from "@/lib/booking-helpers";
import { useSupportContact } from "@/lib/use-support-contact";
import { cn } from "@/lib/utils";

const linkClass =
  "hover:text-foreground inline-flex min-h-11 items-center gap-1.5 underline-offset-4 transition-colors hover:underline";

/** Footer for public pages (login, join, privacy, terms). */
export function SiteFooter({ className }: { className?: string }) {
  const { t } = useTranslation();
  const contact = useSupportContact();
  const year = new Date().getFullYear();
  return (
    <footer
      className={cn(
        "text-muted-foreground mx-auto flex w-full max-w-sm flex-col items-center text-center text-xs",
        className,
      )}
    >
      {contact ? (
        <a
          href={whatsappUrl(contact, t("footer.supportText"))}
          target="_blank"
          rel="noopener noreferrer"
          className="bg-card shadow-soft text-foreground hover:bg-accent inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-medium transition-colors"
        >
          <MessageCircle className="size-4 text-[#25D366]" strokeWidth={2} aria-hidden />
          {t("footer.support")}
        </a>
      ) : null}

      <nav aria-label={t("footer.legal")} className="mt-2 flex items-center gap-4 text-sm">
        <Link to="/privacy" className={linkClass}>
          {t("footer.privacy")}
        </Link>
        <span aria-hidden>·</span>
        <Link to="/terms" className={linkClass}>
          {t("footer.terms")}
        </Link>
      </nav>

      <div className="bg-border my-3 h-px w-16" aria-hidden />

      <p className="text-[11px] tracking-wide uppercase">{t("footer.madeBy")}</p>
      <a
        href={MAKER.url}
        target="_blank"
        rel="noopener"
        className="text-foreground mt-0.5 text-sm font-semibold hover:underline"
      >
        {t("footer.maker")}
      </a>
      <p className="mt-1 max-w-xs">{t("footer.makerAbout")}</p>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4">
        <a href={MAKER.url} target="_blank" rel="noopener" className={linkClass}>
          <Globe className="size-3.5" strokeWidth={1.75} aria-hidden />
          {MAKER.host}
        </a>
        <a href={`mailto:${MAKER.email}`} className={linkClass} aria-label={t("footer.email")}>
          <Mail className="size-3.5" strokeWidth={1.75} aria-hidden />
          {MAKER.email}
        </a>
        <a href={MAKER.instagram} target="_blank" rel="noopener noreferrer" className={linkClass}>
          <Instagram className="size-3.5" strokeWidth={1.75} aria-hidden />
          {t("footer.instagram")}
        </a>
      </div>

      <p className="mt-2 text-[11px]">
        © {year} LibraryPro · {t("footer.version", { version: APP_VERSION })}
      </p>
    </footer>
  );
}
