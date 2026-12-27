import { describe, expect, it } from "vitest";
import { parsePayReqFix } from "@/lib/payreq-fix";

describe("payment request fix", () => {
  it("accepts a valid fix and strips spaces from UTR", () => {
    expect(parsePayReqFix({ utr: "1234 5678 9012", amount: "499.5", days: "30" })).toEqual({
      utr: "123456789012",
      amount_paid: 499.5,
      days: 30,
    });
  });
  it("rejects bad values", () => {
    expect(parsePayReqFix({ utr: "123", amount: "1", days: "1" })).toBe("utr");
    expect(parsePayReqFix({ utr: "123456789012", amount: "0", days: "1" })).toBe("amount");
    expect(parsePayReqFix({ utr: "123456789012", amount: "10", days: "1101" })).toBe("days");
  });
});
