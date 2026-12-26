import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useBranch } from "@/lib/branch-context";
import { useLibraryName } from "@/lib/booking-queries";
import {
  MESSAGE_KEYS,
  fillTemplate,
  messageText,
  readTemplates,
  type MessageKey,
  type MessageVars,
} from "@/lib/message-templates";
import { splitWifi } from "@/lib/seat-helpers";
import { parseUpiQr } from "@/lib/upi-qr";

/** App's default text for each message, in the current language. */
export function useDefaultMessages(): Record<MessageKey, string> {
  const { t } = useTranslation();
  return Object.fromEntries(
    MESSAGE_KEYS.map((k) => [
      k,
      t(`x27.msg.defaults.${k}`, { interpolation: { escapeValue: false } }),
    ]),
  ) as Record<MessageKey, string>;
}

/**
 * msg("fee", { name, amount, date }) → the active library's WhatsApp text, with the
 * library name, its UPI ID, rules and WiFi filled in automatically.
 */
export function useMessages() {
  const { branch } = useBranch();
  const library = useLibraryName(branch?.org_id);
  const defaults = useDefaultMessages();
  const libName = library.data || branch?.name || "";
  return useCallback(
    (key: MessageKey, vars: MessageVars = {}) => {
      const wifi = splitWifi(branch?.wifi_text ?? null);
      const upi = parseUpiQr(branch?.upi_qr)?.pa ?? branch?.upi_id ?? "";
      return messageText(key, readTemplates(branch?.seat_colors), defaults, {
        library: libName,
        upi,
        rules: branch?.rules_text ?? "",
        wifi: [wifi.network, wifi.password].filter(Boolean).join(" / "),
        ...vars,
      });
    },
    [branch, defaults, libName],
  );
}

/**
 * For the WhatsApp messages page: the library's saved text for a type, and a filler that
 * adds the library name, UPI, rules and WiFi to any text the owner edits for one send.
 */
export function useMessageFiller() {
  const { branch } = useBranch();
  const library = useLibraryName(branch?.org_id);
  const defaults = useDefaultMessages();
  const libName = library.data || branch?.name || "";
  const templateFor = useCallback(
    (key: MessageKey) => readTemplates(branch?.seat_colors)[key] || defaults[key],
    [branch, defaults],
  );
  const fill = useCallback(
    (text: string, vars: MessageVars = {}) => {
      const wifi = splitWifi(branch?.wifi_text ?? null);
      const upi = parseUpiQr(branch?.upi_qr)?.pa ?? branch?.upi_id ?? "";
      return fillTemplate(text, {
        library: libName,
        upi,
        rules: branch?.rules_text ?? "",
        wifi: [wifi.network, wifi.password].filter(Boolean).join(" / "),
        ...vars,
      });
    },
    [branch, libName],
  );
  return { templateFor, fill, libName };
}
