import { isPublicKey, type VapidKeys } from "@/lib/web-push";

/**
 * Server-only. VAPID keys from Worker secrets (Step 7.1), shared by the test push and the
 * cron chunk endpoint (Step 7.2). `env` = a Worker env object (cron) or a reader (serverEnv).
 * Null = Super Admin hasn't added the keys yet.
 */
export async function readVapidKeys(
  read: (name: string) => Promise<string | undefined> | string | undefined,
  fallbackSubject: () => Promise<string> | string,
): Promise<VapidKeys | null> {
  const publicKey = (await read("VAPID_PUBLIC_KEY"))?.trim();
  const privateKey = (await read("VAPID_PRIVATE_KEY"))?.trim();
  if (!publicKey || !privateKey || !isPublicKey(publicKey)) return null;
  let subject = (await read("VAPID_SUBJECT"))?.trim() ?? "";
  if (!/^(mailto:|https:\/\/)/.test(subject)) subject = await fallbackSubject();
  return { publicKey, privateKey, subject };
}
