import { describe, expect, it } from "vitest";
import {
  cleanExtras,
  extraKey,
  fillTemplate,
  readMessageSettings,
  unknownPlaceholders,
  writeMessageSettings,
} from "@/lib/message-templates";
import { libraryVars } from "@/lib/use-messages";
import type { BranchRow } from "@/lib/branch-context";

const branch: BranchRow = {
  id: "b1",
  org_id: "o1",
  name: "Main Branch",
  address: "Market road",
  total_seats: 10,
  general_seats: 10,
  default_fee: 800,
  upi_id: "branch@upi",
  wifi_text: null,
  rules_text: "Silence please",
  reminder_days: 3,
};

describe("message details", () => {
  it("makes {words} from detail names", () => {
    expect(extraKey("Locker fee")).toBe("locker_fee");
    expect(extraKey("  Hall No. 2 ")).toBe("hall_no_2");
    expect(extraKey("छुट्टी")).toBe("");
  });

  it("keeps only valid, unique own details that don't clash with app words", () => {
    expect(
      cleanExtras([
        { label: "Locker fee", value: "₹200" },
        { label: "locker fee", value: "dup" },
        { label: "Name", value: "clash" },
        { label: "", value: "x" },
        "bad",
      ]),
    ).toEqual([{ key: "locker_fee", label: "Locker fee", value: "₹200" }]);
  });

  it("message details win over branch values; empty ones fall back", () => {
    const seat_colors = writeMessageSettings(
      {},
      {
        lateFee: 0,
        lateFeeMode: "once",
        contact: "98",
        timing: "6-11",
        libraryName: "Success Library",
        upi: "lib@upi",
        extras: [{ key: "locker_fee", label: "Locker fee", value: "₹200" }],
      },
    );
    const vars = libraryVars({ ...branch, seat_colors }, "Org");
    expect(vars).toMatchObject({
      library: "Success Library",
      upi: "lib@upi",
      address: "Market road",
      rules: "Silence please",
      locker_fee: "₹200",
    });
    expect(fillTemplate("*{library}* | {locker_fee}\nUPI: {upi}", vars)).toBe(
      "*Success Library* | ₹200\nUPI: lib@upi",
    );
    expect(readMessageSettings(seat_colors).extras).toHaveLength(1);
  });

  it("finds {words} the app can't fill", () => {
    expect(unknownPlaceholders("*{sucess library}* {library} {name} {hall}", ["hall"])).toEqual([
      "{sucess library}",
    ]);
  });
});
