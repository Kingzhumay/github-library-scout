import { describe, expect, it } from "vitest";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";
import { createDefaultInputs, getAssumptionsSummary } from "@/lib/estimate-calculator";

describe("getAssumptionsSummary", () => {
  it("lists the inputs behind capacity in a fixed order", () => {
    const inputs = createDefaultInputs();
    const items = getAssumptionsSummary(inputs);
    expect(items.map((i) => i.key)).toEqual([
      "averageStudents",
      "activeShare",
      "activityLevel",
      "monthsHistory",
      "photoShare",
      "growth",
      "responseSize",
      "dbPerStudentMonth",
    ]);
    expect(items[0]?.value).toBe(inputs.studentsPerLibrary);
    expect(items[2]?.value).toBe(inputs.activity);
    expect(items[6]?.value).toBe(inputs.assumptions.responseKB);
  });

  it("has every label in all three languages", () => {
    const keys = [
      ...getAssumptionsSummary(createDefaultInputs()).map((i) => i.key),
      "assumptionsTitle",
      "assumptionMonths",
    ];
    for (const loc of [en, hi, hinglish]) {
      for (const k of keys) expect((loc.estimateCalc as Record<string, unknown>)[k]).toBeTruthy();
    }
  });
});
