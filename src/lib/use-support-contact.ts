import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getJoinInfo } from "@/lib/join.functions";

// One fetch per page load; null until loaded or when no public number is set.
let cached: string | null | undefined;

/** Super Admin's public WhatsApp number (platform_settings.admin_contact_number). */
export function useSupportContact(): string | null {
  const load = useServerFn(getJoinInfo);
  const [contact, setContact] = useState<string | null>(cached ?? null);
  useEffect(() => {
    if (cached !== undefined) return;
    let off = false;
    load({ data: {} })
      .then((info) => {
        cached = info.contact;
        if (!off) setContact(info.contact);
      })
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [load]);
  return contact;
}
