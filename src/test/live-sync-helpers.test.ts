import { describe, expect, it } from "vitest";
import { keysFor, toneFor, type Change } from "@/lib/live-sync-helpers";

const c = (p: Partial<Change>): Change => ({
  table: "x",
  eventType: "INSERT",
  new: {},
  old: {},
  ...p,
});

describe("toneFor", () => {
  it("super admin hears payments, verifications and referral sign-ups", () => {
    expect(toneFor(c({ table: "payment_requests" }), true)).toBe("payment");
    expect(
      toneFor(
        c({
          table: "payment_requests",
          eventType: "UPDATE",
          new: { status: "verified" },
          old: { status: "pending" },
        }),
        true,
      ),
    ).toBe("accepted");
    expect(toneFor(c({ table: "organizations", new: { referred_by: "o1" } }), true)).toBe(
      "referral",
    );
    expect(toneFor(c({ table: "organizations", new: { referred_by: null } }), true)).toBeNull();
  });
  it("owner hears fee payments and an accepted subscription", () => {
    expect(toneFor(c({ table: "payments" }), false)).toBe("payment");
    expect(
      toneFor(
        c({ table: "payment_requests", eventType: "UPDATE", new: { status: "verified" } }),
        false,
      ),
    ).toBe("accepted");
    expect(
      toneFor(
        c({ table: "payment_requests", eventType: "UPDATE", new: { status: "rejected" } }),
        false,
      ),
    ).toBeNull();
    expect(toneFor(c({ table: "students" }), false)).toBeNull();
  });
});

describe("keysFor", () => {
  it("refreshes the owner's lock state when the library row changes", () => {
    expect(keysFor("organizations", false)).toContainEqual(["my-org"]);
    expect(keysFor("payment_requests", true)).toContainEqual(["payment-requests"]);
    expect(keysFor("nothing", false)).toEqual([]);
  });
});
