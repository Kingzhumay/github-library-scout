import { describe, expect, it } from "vitest";
import {
  CLOUDFLARE_FREE,
  GB,
  SUPABASE_METERS,
  daysUntil,
  formatBytes,
  hoursUntil,
  includedFor,
  meterPercent,
  meterQuantity,
  parseCloudflare,
  projectRef,
  r2Class,
  utcWindows,
} from "@/lib/usage-meters";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const now = new Date("2026-12-29T05:12:00Z");

describe("reset windows", () => {
  it("daily resets at 00:00 UTC (05:30 IST), monthly on the 1st", () => {
    const w = utcWindows(now);
    expect(w.dayStart.toISOString()).toBe("2026-12-29T00:00:00.000Z");
    expect(w.nextDay.toISOString()).toBe("2026-12-30T00:00:00.000Z");
    expect(w.monthStart.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(w.nextMonth.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(hoursUntil(w.nextDay.toISOString(), now)).toBe(19);
    expect(daysUntil(w.nextMonth.toISOString(), now)).toBe(2);
    expect(daysUntil("2020-01-01T00:00:00Z", now)).toBe(0);
  });
});

describe("meterPercent / formatBytes", () => {
  it("caps and handles zero limits", () => {
    expect(meterPercent(70, 100)).toBe(70);
    expect(meterPercent(500, 100)).toBe(100);
    expect(meterPercent(5, 0)).toBe(0);
    expect(formatBytes(2.5 * GB)).toBe("2.50 GB");
    expect(formatBytes(13_500_000)).toBe("13.5 MB");
  });
});

describe("Cloudflare", () => {
  it("adds requests, CPU errors, R2 classes and the latest storage per bucket", () => {
    const m = parseCloudflare(
      {
        data: {
          viewer: {
            accounts: [
              {
                workers: [
                  { sum: { requests: 900 }, dimensions: { status: "success" } },
                  { sum: { requests: 3 }, dimensions: { status: "exceededResources" } },
                ],
                r2ops: [
                  { sum: { requests: 10 }, dimensions: { actionType: "PutObject" } },
                  { sum: { requests: 40 }, dimensions: { actionType: "GetObject" } },
                  { sum: { requests: 5 }, dimensions: { actionType: "DeleteObject" } },
                ],
                r2store: [
                  { max: { payloadSize: 2000, metadataSize: 10 }, dimensions: { bucketName: "p" } },
                  { max: { payloadSize: 1000, metadataSize: 10 }, dimensions: { bucketName: "p" } },
                ],
              },
            ],
          },
        },
      },
      now,
    );
    const by = Object.fromEntries(m.map((x) => [x.id, x]));
    expect(by["cf_requests"]!.used).toBe(903);
    expect(by["cf_requests"]!.limit).toBe(CLOUDFLARE_FREE.requestsPerDay);
    expect(by["cf_requests"]!.resetAt).toBe("2026-12-30T00:00:00.000Z");
    expect(by["cf_cpu_errors"]!.used).toBe(3);
    expect(by["cf_r2_class_a"]!.used).toBe(10);
    expect(by["cf_r2_class_b"]!.used).toBe(40);
    expect(by["cf_r2_class_b"]!.resetAt).toBe("2027-01-01T00:00:00.000Z");
    expect(by["cf_r2_storage"]!.used).toBe(2010);
    expect(by["cf_r2_storage"]!.reset).toBe("never");
    expect(r2Class("DeleteObject")).toBeNull();
  });
  it("throws on GraphQL errors", () => {
    expect(() => parseCloudflare({ errors: [{ message: "not authorized" }] }, now)).toThrow(
      "LP_CF_not authorized",
    );
  });
});

describe("Supabase", () => {
  it("reads variants, sizes and plan limits", () => {
    const egress = {
      data: {
        attributes: {
          aggregation: "sum",
          summary: {
            quantity: 9,
            variants: [
              { variant: "uncached", quantity: 7 },
              { variant: "cached", quantity: 2 },
            ],
          },
        },
      },
    };
    expect(meterQuantity(egress, "egress", "uncached")).toBe(7);
    expect(meterQuantity(egress, "egress", "cached")).toBe(2);
    const storage = {
      data: {
        attributes: {
          aggregation: "sum",
          summary: { quantity: 999 },
          buckets: [{ quantity: 5 }, { quantity: 8 }, { quantity: 0 }],
        },
      },
    };
    expect(meterQuantity(storage, "storage_size", null)).toBe(8);
    expect(
      meterQuantity(
        { data: { attributes: { aggregation: "last", summary: { quantity: 12 } } } },
        "monthly_active_users",
        null,
      ),
    ).toBe(12);
    expect(
      includedFor("sb_egress_cached", "egress", "cached", [
        {
          meter: "egress",
          variant: "cached",
          unit: { base_units: GB },
          included: { quantity: 250 },
        },
      ]),
    ).toBe(250 * GB);
    expect(includedFor("sb_mau", "monthly_active_users", null, [])).toBe(50_000);
    expect(projectRef("https://abcdefghijklmnopqrst.supabase.co")).toBe("abcdefghijklmnopqrst");
  });
  it("has text for every meter in every language", () => {
    for (const l of [en, hi, hinglish]) {
      for (const [id] of SUPABASE_METERS) expect(l.usage.meters[id]).toBeTruthy();
      expect(l.usage.meters.cf_requests).toBeTruthy();
      expect(l.usage.resetDaily).toContain("{{hours}}");
      expect(l.usage.resetOn).toContain("{{days}}");
      expect(l.usage.sbApiUnavailable).toBeTruthy();
      expect(l.usage.openDashboard).toBeTruthy();
    }
  });
});
