import { z } from "zod";

/** Indian mobile numbers, same rule as the login screen. */
export const MOBILE_RE = /^[6-9]\d{9}$/;

export const createOwnerInput = z.object({
  accessToken: z.string().min(1),
  libraryName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  mobile: z.string().regex(MOBILE_RE),
  city: z.string().trim().max(80).optional().default(""),
  planId: z.uuid(),
  planExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Referral code of the library that sent this one (Step 13E-2). Blank = none. */
  referralCode: z
    .string()
    .optional()
    .default("")
    .transform((v) => v.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .refine((v) => v === "" || /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(v)),
  /** First subscription entry, saved to Income (plan_history) with the library. */
  payment: z
    .object({
      type: z.enum(["free_trial", "paid_trial", "paid"]),
      mode: z.enum(["upi", "cash", "free"]),
      amount: z.number().min(0).max(1000000),
    })
    .optional(),
});
export type CreateOwnerInput = z.input<typeof createOwnerInput>;

export type OwnerCredentials = {
  mobile: string;
  password: string;
  libraryName: string;
  orgId?: string;
};

export const resetOwnerPasswordInput = z.object({
  accessToken: z.string().min(1),
  orgId: z.uuid(),
  /** Empty → a new temporary password is generated. */
  password: z.string().max(72).optional().default(""),
  mustChange: z.boolean().optional().default(true),
});
export type ResetOwnerPasswordInput = z.input<typeof resetOwnerPasswordInput>;

/** Error codes thrown by the server function; the UI maps them to translated messages. */
export const OWNER_ERRORS = [
  "LP_NOT_CONFIGURED",
  "LP_UNAUTHORIZED",
  "LP_FORBIDDEN",
  "LP_INVALID_PLAN",
  "LP_DUPLICATE_MOBILE",
  "LP_NO_OWNER",
  "LP_WEAK_PASSWORD",
  "LP_REFERRAL_INVALID",
  "LP_REFERRAL_SELF",
  "LP_FAILED",
] as const;
export type OwnerErrorCode = (typeof OWNER_ERRORS)[number];

export function ownerErrorCode(err: unknown): OwnerErrorCode {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return OWNER_ERRORS.find((c) => msg.includes(c)) ?? "LP_FAILED";
}

/** Temporary password like Lib@482173, from a cryptographic random source. */
export function generateTempPassword(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return `Lib@${(100000 + (buf[0]! % 900000)).toString()}`;
}
