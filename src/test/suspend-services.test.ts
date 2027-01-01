import { describe, expect, it } from "vitest";
import {
  ALL_OFF,
  SUSPEND_SERVICES,
  normalizeKeepOn,
  sameServices,
  serviceMap,
  serviceOn,
} from "@/lib/suspend-services";
import { libraryState } from "@/lib/student-login-helpers";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const today = "2027-01-01";
const live = { suspended: false, plan_expiry: "2027-01-10", deleted_at: null, suspend_keep_on: [] };

describe("Step 8.8a suspend services", () => {
  it("live library: every service on", () => {
    for (const s of SUSPEND_SERVICES) expect(serviceOn(live, s, today)).toBe(true);
  });

  it("suspended with empty list: everything off (old behaviour)", () => {
    const org = { ...live, suspended: true };
    for (const s of SUSPEND_SERVICES) expect(serviceOn(org, s, today)).toBe(false);
  });

  it("suspended: only kept-on services work", () => {
    const org = { ...live, suspended: true, suspend_keep_on: ["fees", "student_app"] };
    expect(serviceOn(org, "fees", today)).toBe(true);
    expect(serviceOn(org, "student_app", today)).toBe(true);
    expect(serviceOn(org, "students", today)).toBe(false);
    expect(serviceOn(org, "expenses", today)).toBe(false);
  });

  it("expiry, delete and missing library lock everything whatever is kept on", () => {
    const all = [...SUSPEND_SERVICES];
    expect(
      serviceOn({ ...live, plan_expiry: "2026-12-31", suspend_keep_on: all }, "fees", today),
    ).toBe(false);
    expect(serviceOn({ ...live, plan_expiry: null }, "fees", today)).toBe(false);
    expect(
      serviceOn(
        { ...live, deleted_at: "2027-01-01T00:00:00Z", suspend_keep_on: all },
        "fees",
        today,
      ),
    ).toBe(false);
    expect(serviceOn(null, "fees", today)).toBe(false);
    expect(serviceOn({ ...live, plan_expiry: today }, "fees", today)).toBe(true);
  });

  it("normalizeKeepOn drops unknown / repeated values and keeps a fixed order", () => {
    expect(normalizeKeepOn(["fees", "wifi", "students", "fees", 3])).toEqual(["students", "fees"]);
    expect(normalizeKeepOn(null)).toEqual([]);
    expect(normalizeKeepOn("fees")).toEqual([]);
    expect(sameServices(["fees", "students"], ["students", "fees"])).toBe(true);
    expect(sameServices(["fees"], ["students"])).toBe(false);
  });

  it("every service has a name and help text in en / hi / hinglish", () => {
    for (const loc of [en, hi, hinglish]) {
      for (const s of SUSPEND_SERVICES) {
        expect(loc.x88.service[s].length).toBeGreaterThan(2);
        expect(loc.x88.about[s].length).toBeGreaterThan(5);
      }
      expect(loc.x88.title).toContain("{{name}}");
    }
  });
});

describe("Step 8.8b suspend services in the apps", () => {
  it("serviceMap gives every service at once (owner / staff screens)", () => {
    const org = { ...live, suspended: true, suspend_keep_on: ["students", "fees"] };
    expect(serviceMap(org, today)).toEqual({
      students: true,
      fees: true,
      setup: false,
      expenses: false,
      announcements: false,
      student_app: false,
    });
    expect(serviceMap({ ...live, plan_expiry: "2026-12-01" }, today)).toEqual(ALL_OFF);
    expect(Object.values(serviceMap(live, today)).every(Boolean)).toBe(true);
  });

  it("student app stays live when Super Admin kept Student app on", () => {
    const sus = { suspended: true, plan_expiry: "2027-01-10" };
    expect(libraryState(sus, today)).toBe("suspended");
    expect(libraryState({ ...sus, suspend_keep_on: ["fees"] }, today)).toBe("suspended");
    expect(libraryState({ ...sus, suspend_keep_on: ["student_app"] }, today)).toBe("live");
    // Plan over → closed whatever is kept on.
    expect(
      libraryState({ ...sus, plan_expiry: "2026-12-31", suspend_keep_on: ["student_app"] }, today),
    ).toBe("suspended");
    expect(
      libraryState(
        { suspended: false, plan_expiry: "2026-12-31", suspend_keep_on: ["student_app"] },
        today,
      ),
    ).toBe("expired");
    // Column missing (8.8a SQL not run) = old behaviour.
    expect(libraryState({ ...sus, suspend_keep_on: undefined }, today)).toBe("suspended");
  });
});
