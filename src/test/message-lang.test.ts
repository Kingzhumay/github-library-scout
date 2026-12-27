import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import {
  MESSAGE_KEYS,
  MSG_LANGS,
  fillTemplate,
  readMessageSettings,
  readTemplates,
  writeMessageSettings,
  writeTemplates,
} from "@/lib/message-templates";
import { libraryVars } from "@/lib/use-messages";
import type { BranchRow } from "@/lib/branch-context";

describe("message language and library name", () => {
  it("keeps text per language and folds in older text", () => {
    const old = { a: 1, messages: { fee: "Old {name}" } };
    expect(readTemplates(old, "hi")).toEqual({ fee: "Old {name}" });
    const saved = writeTemplates(old, { fee: "Hindi {name}" }, "hi");
    expect(saved).not.toHaveProperty("messages");
    expect(saved).toMatchObject({ a: 1 });
    expect(readTemplates(saved, "hi")).toEqual({ fee: "Hindi {name}" });
    expect(readTemplates(saved, "en")).toEqual({});
    const both = writeTemplates(saved, { late: "Late" }, "en");
    expect(readTemplates(both, "hi")).toEqual({ fee: "Hindi {name}" });
    expect(readTemplates(both, "en")).toEqual({ late: "Late" });
  });

  it("saves library name and language without losing other details", () => {
    const s1 = writeMessageSettings(
      {},
      {
        lateFee: 20,
        lateFeeMode: "day",
        contact: "9",
        timing: "",
        libraryName: " Success Library ",
        lang: "hinglish",
      },
    );
    expect(readMessageSettings(s1)).toMatchObject({
      libraryName: "Success Library",
      lang: "hinglish",
    });
    // Saving details without these two keeps them.
    const s2 = writeMessageSettings(s1, {
      lateFee: 30,
      lateFeeMode: "once",
      contact: "9",
      timing: "",
    });
    expect(readMessageSettings(s2)).toMatchObject({
      lateFee: 30,
      libraryName: "Success Library",
      lang: "hinglish",
    });
    expect(readMessageSettings({ msgSettings: { lang: "fr" } }).lang).toBe("");
  });

  it("uses the message library name over the account name", () => {
    const branch = {
      seat_colors: { msgSettings: { libraryName: "Success Library" } },
      upi_id: "lib@upi",
    } as unknown as BranchRow;
    expect(libraryVars(branch, "Sucess").library).toBe("Success Library");
    expect(libraryVars({ seat_colors: {} } as unknown as BranchRow, "Sucess").library).toBe(
      "Sucess",
    );
  });

  it("every language has every default message with the library name", () => {
    for (const l of MSG_LANGS) {
      const t = i18n.getFixedT(l);
      for (const k of MESSAGE_KEYS) {
        const text = t(`x27.msg.defaults.${k}`, { interpolation: { escapeValue: false } });
        expect(text).toContain("{library}");
        expect(text).toContain("{name}");
      }
    }
  });

  it("fills the fee message for each student, dropping empty lines", () => {
    const t = i18n.getFixedT("en");
    const tpl = t("x27.msg.defaults.fee", { interpolation: { escapeValue: false } });
    const out = fillTemplate(tpl, {
      library: "Success Library",
      name: "King",
      date: "26 Jan 2027",
      amount: "₹0",
      upi: "Lib@upi",
    });
    expect(out.split("\n")[0]).toBe("*Success Library* | Fee Due Notice ⏰");
    expect(out).toContain("Hi King,");
    expect(out).toContain("• Pay via UPI: Lib@upi");
    expect(out).not.toContain("Seat:");
  });
});
