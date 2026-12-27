import { describe, expect, it } from "vitest";
import {
  customCategory,
  customTypeId,
  lateDays,
  lateFeeFor,
  matchesSearch,
  suggestedFilter,
  templateKey,
  type Recipient,
} from "@/lib/bulk-message-helpers";
import {
  CUSTOM_TYPES_MAX,
  PLACEHOLDERS,
  fillTemplate,
  insertAt,
  readCustomTypes,
  readMessageSettings,
  writeCustomTypes,
  writeMessageSettings,
  writeTemplates,
} from "@/lib/message-templates";

const r = (over: Partial<Recipient> = {}): Recipient => ({
  id: "a",
  name: "Asha Verma",
  phone: "98765 43210",
  joinedOn: "2026-11-01",
  seat: "12",
  start: "2026-12-01",
  till: "2026-12-31",
  daysLeft: -4,
  balance: 500,
  fee: 800,
  ...over,
});

describe("student search", () => {
  it("finds by name, mobile digits or seat number", () => {
    expect(matchesSearch(r(), "asha")).toBe(true);
    expect(matchesSearch(r(), "verma")).toBe(true);
    expect(matchesSearch(r(), "43210")).toBe(true);
    expect(matchesSearch(r(), "12")).toBe(true);
    expect(matchesSearch(r(), "seat 12")).toBe(true);
    expect(matchesSearch(r(), "1")).toBe(false);
    expect(matchesSearch(r(), "rahul")).toBe(false);
    expect(matchesSearch(r(), "  ")).toBe(true);
  });
});

describe("late fee", () => {
  it("is zero before the booking ends or without a late fee", () => {
    expect(lateDays(r({ daysLeft: 3 }))).toBe(0);
    expect(lateFeeFor(r({ daysLeft: 3 }), { lateFee: 50, lateFeeMode: "day" })).toBe(0);
    expect(lateFeeFor(r(), { lateFee: 0, lateFeeMode: "once" })).toBe(0);
    expect(lateFeeFor(r({ daysLeft: null }), { lateFee: 50, lateFeeMode: "once" })).toBe(0);
  });
  it("is fixed once, or per day late", () => {
    expect(lateDays(r())).toBe(4);
    expect(lateFeeFor(r(), { lateFee: 100, lateFeeMode: "once" })).toBe(100);
    expect(lateFeeFor(r(), { lateFee: 20, lateFeeMode: "day" })).toBe(80);
  });
});

describe("message details settings", () => {
  it("reads safe values and keeps other keys when saving", () => {
    expect(readMessageSettings(null)).toEqual({
      lateFee: 0,
      lateFeeMode: "once",
      contact: "",
      timing: "",
      libraryName: "",
      lang: "",
      upi: "",
      address: "",
      wifi: "",
      rules: "",
      extras: [],
    });
    const saved = writeMessageSettings(
      { a: 1, messages: { fee: "x" } },
      { lateFee: 50.4, lateFeeMode: "day", contact: " 98765 ", timing: "6 AM – 11 PM" },
    );
    expect(saved).toMatchObject({ a: 1, messages: { fee: "x" } });
    expect(readMessageSettings(saved)).toEqual({
      lateFee: 50,
      lateFeeMode: "day",
      contact: "98765",
      timing: "6 AM – 11 PM",
      libraryName: "",
      lang: "",
      upi: "",
      address: "",
      wifi: "",
      rules: "",
      extras: [],
    });
    expect(readMessageSettings({ msgSettings: { lateFee: -5, lateFeeMode: "x" } })).toMatchObject({
      lateFee: 0,
      lateFeeMode: "once",
    });
  });
  it("saving templates keeps details and own types", () => {
    const base = writeCustomTypes(
      writeMessageSettings({}, { lateFee: 10, lateFeeMode: "once", contact: "", timing: "" }),
      [{ id: "t1", name: "Holiday", text: "Closed on {date}" }],
    );
    const after = writeTemplates(base, { fee: "Pay" });
    expect(readMessageSettings(after).lateFee).toBe(10);
    expect(readCustomTypes(after)).toHaveLength(1);
  });
});

describe("own message types", () => {
  it("drops bad rows, duplicates and keeps at most the limit", () => {
    const list = readCustomTypes({
      msgTypes: [
        { id: "t1", name: "Holiday", text: "Closed" },
        { id: "t1", name: "Dup", text: "x" },
        { id: "t2", name: "A", text: "short name" },
        { id: "t3", name: "No text", text: "  " },
        { id: "bad id!", name: "Bad", text: "x" },
        "junk",
      ],
    });
    expect(list).toEqual([{ id: "t1", name: "Holiday", text: "Closed" }]);
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: `t${i}`,
      name: `Type ${i}`,
      text: "x",
    }));
    expect(readCustomTypes(writeCustomTypes({}, many))).toHaveLength(CUSTOM_TYPES_MAX);
  });
  it("own types have no built-in template and start with all students", () => {
    const c = customCategory("t1");
    expect(customTypeId(c)).toBe("t1");
    expect(customTypeId("fee")).toBeNull();
    expect(templateKey(c)).toBeNull();
    expect(suggestedFilter(c)).toBe("all");
    expect(suggestedFilter("late")).toBe("late");
  });
});

describe("placeholders", () => {
  it("inserts at the cursor", () => {
    expect(insertAt("Hi !", "{name}", 3, 3)).toEqual({ text: "Hi {name}!", cursor: 9 });
    expect(insertAt("Hi", "{name}")).toEqual({ text: "Hi{name}", cursor: 8 });
  });
  it("fills new placeholders and drops empty late-fee lines", () => {
    expect(PLACEHOLDERS).toContain("late_fee");
    const tpl = "Hi {name}\nLate fee: {late_fee}\nTotal: {total}\nContact: {contact}";
    expect(fillTemplate(tpl, { name: "Asha", late_fee: "", total: "", contact: "" })).toBe(
      "Hi Asha",
    );
    expect(
      fillTemplate(tpl, { name: "Asha", late_fee: "₹80", total: "₹580", contact: "9876" }),
    ).toBe("Hi Asha\nLate fee: ₹80\nTotal: ₹580\nContact: 9876");
  });
});
