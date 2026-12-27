import { describe, expect, it } from "vitest";
import {
  RELEASES,
  groupHighlights,
  parseHighlights,
  pendingReleases,
  reachesPlan,
  summaryFromMessage,
  updatePlainText,
  validateUpdate,
  type Highlight,
} from "@/lib/release-notes";
import { profitTone, zeroOffset } from "@/lib/money-tone";

const h = (type: Highlight["type"], title: string, text = ""): Highlight => ({
  type,
  emoji: "✨",
  title,
  text,
});

describe("release notes", () => {
  it("every shipped release has a unique id and valid highlights", () => {
    const ids = RELEASES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of RELEASES) {
      expect(validateUpdate(r.title, parseHighlights(r.highlights))).toBeNull();
    }
  });

  it("pending = not yet published, drafted or skipped, newest first", () => {
    const rs = [
      { ...RELEASES[0]!, id: "a", date: "2026-12-01" },
      { ...RELEASES[0]!, id: "b", date: "2026-12-20" },
      { ...RELEASES[0]!, id: "c", date: "2026-12-10" },
    ];
    expect(pendingReleases(rs, ["a"]).map((r) => r.id)).toEqual(["b", "c"]);
    expect(pendingReleases(rs, ["a", "b", "c"])).toEqual([]);
  });

  it("parses junk safely and caps fields", () => {
    expect(parseHighlights(null)).toEqual([]);
    expect(parseHighlights("x")).toEqual([]);
    const out = parseHighlights([
      { type: "weird", title: "  Hi  ", text: "t" },
      { title: "", text: "" },
      7,
      { type: "fixed", title: "x".repeat(500), emoji: "" },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ type: "new", title: "Hi", emoji: "✨" });
    expect(out[1]!.title.length).toBe(60);
    expect(out[1]!.emoji).toBe("🛠️");
  });

  it("groups in New → Improved → Fixed order", () => {
    const g = groupHighlights([
      h("fixed", "f"),
      h("new", "n1"),
      h("improved", "i"),
      h("new", "n2"),
    ]);
    expect(g.map((x) => x.type)).toEqual(["new", "improved", "fixed"]);
    expect(g[0]!.items.map((x) => x.title)).toEqual(["n1", "n2"]);
  });

  it("plain text keeps summary first and round-trips it", () => {
    const list = [h("new", "Dues list", "See who owes")];
    const msg = updatePlainText("Big update", list);
    expect(msg).toBe("Big update\n✨ Dues list: See who owes");
    expect(summaryFromMessage(msg, list)).toBe("Big update");
    expect(summaryFromMessage(updatePlainText("", list), list)).toBe("");
  });

  it("validates title and highlight lines", () => {
    expect(validateUpdate("", [h("new", "a")])).toBe("title");
    expect(validateUpdate("Title", [])).toBe("highlights");
    expect(validateUpdate("Title", [h("new", " ", "text")])).toBe("highlightEmpty");
    expect(validateUpdate("Title", [h("new", "a")])).toBeNull();
  });

  it("empty plan list reaches every plan, including future ones", () => {
    expect(reachesPlan([], "future-plan")).toBe(true);
    expect(reachesPlan(null, null)).toBe(true);
    expect(reachesPlan(["p1"], "p1")).toBe(true);
    expect(reachesPlan(["p1"], "p2")).toBe(false);
    expect(reachesPlan(["p1"], null)).toBe(false);
  });
});

describe("money colours", () => {
  it("profit is green at zero and above, red below", () => {
    expect(profitTone(0)).toBe("income");
    expect(profitTone(500)).toBe("income");
    expect(profitTone(-1)).toBe("expense");
  });
  it("finds where the profit line crosses zero", () => {
    expect(zeroOffset([10, 20])).toBe(1);
    expect(zeroOffset([-10, -5])).toBe(0);
    expect(zeroOffset([30, -10])).toBe(0.75);
    expect(zeroOffset([])).toBe(1);
  });
});
