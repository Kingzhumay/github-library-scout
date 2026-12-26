import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useBranch } from "@/lib/branch-context";
import { useLibraryName } from "@/lib/booking-queries";
import {
  MESSAGE_KEYS,
  fillTemplate,
  messageText,
  readCustomTypes,
  readMessageSettings,
  readTemplates,
  type MessageKey,
  type MessageVars,
} from "@/lib/message-templates";
import { setupErrorCode, splitWifi } from "@/lib/seat-helpers";
import { getSupabase } from "@/lib/supabase";
import type { BranchRow } from "@/lib/branch-context";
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

/** Library-wide values every message can use (from Branch settings). */
export function libraryVars(branch: BranchRow | null, libName: string): MessageVars {
  const wifi = splitWifi(branch?.wifi_text ?? null);
  const upi = parseUpiQr(branch?.upi_qr)?.pa ?? branch?.upi_id ?? "";
  const s = readMessageSettings(branch?.seat_colors);
  return {
    library: libName,
    upi,
    rules: branch?.rules_text ?? "",
    wifi: [wifi.network, wifi.password].filter(Boolean).join(" / "),
    address: branch?.address ?? "",
    contact: s.contact,
    timing: s.timing,
  };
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
    (key: MessageKey, vars: MessageVars = {}) =>
      messageText(key, readTemplates(branch?.seat_colors), defaults, {
        ...libraryVars(branch, libName),
        ...vars,
      }),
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
    (text: string, vars: MessageVars = {}) =>
      fillTemplate(text, { ...libraryVars(branch, libName), ...vars }),
    [branch, libName],
  );
  const settings = readMessageSettings(branch?.seat_colors);
  const customTypes = readCustomTypes(branch?.seat_colors);
  return { templateFor, fill, libName, settings, customTypes };
}

/**
 * Save a change to the branch's message data (templates, details, own types).
 * `change` gets the latest saved value and returns the new one; other keys stay.
 * Returns an error text key, or null when saved.
 */
export function useSaveMessageData() {
  const queryClient = useQueryClient();
  return useCallback(
    async (branchId: string, change: (seatColors: unknown) => unknown): Promise<string | null> => {
      const supabase = getSupabase();
      if (!supabase) return "auth.notConfigured";
      // Read fresh so two quick saves (or two phones) don't undo each other.
      const cur = await supabase.from("branches").select("seat_colors").eq("id", branchId).single();
      if (cur.error) return `setup.err.${setupErrorCode(cur.error)}`;
      const { error } = await supabase
        .from("branches")
        .update({ seat_colors: change((cur.data as { seat_colors: unknown }).seat_colors) })
        .eq("id", branchId);
      if (error) return `setup.err.${setupErrorCode(error)}`;
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
      return null;
    },
    [queryClient],
  );
}
