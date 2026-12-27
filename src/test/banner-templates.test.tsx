import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AnnouncementBanner } from "@/components/layout/AnnouncementBanner";
import {
  BANNERS,
  TEMPLATES,
  defaultSpec,
  isBanner,
  parseSpec,
  specToString,
} from "@/lib/banner-styles";
import { READY_ANNOUNCEMENTS } from "@/lib/ready-announcements";
import { en } from "@/locales/en";

describe("banner templates", () => {
  it("round-trips a spec and falls back on unknown parts", () => {
    const s = { t: "cork", c: "rose", s: "gift", k: "offer" } as const;
    expect(parseSpec(specToString(s))).toEqual(s);
    expect(parseSpec("t=tape;c=zzz;s=;k=x")).toEqual(defaultSpec("tape"));
    expect(parseSpec("t=nope")).toBeNull();
    expect(isBanner("classic")).toBe(true);
    expect(isBanner("<b>")).toBe(false);
  });

  it("every spec fits the database check", () => {
    for (const t of TEMPLATES) expect(specToString(defaultSpec(t))).toMatch(/^[a-z0-9=;_-]{1,80}$/);
  });

  it("15 ready messages with text in English and a valid banner", () => {
    expect(READY_ANNOUNCEMENTS).toHaveLength(15);
    for (const r of READY_ANNOUNCEMENTS) {
      expect(parseSpec(r.banner)).not.toBeNull();
      const m = en.bnr.ready.m[r.key];
      expect(m.title.length).toBeGreaterThan(3);
    }
  });

  it("draws every template without images", () => {
    const html = [...TEMPLATES.map((t) => specToString(defaultSpec(t))), ...BANNERS]
      .map((b) =>
        renderToStaticMarkup(
          <AnnouncementBanner style={b} title="Library closed on Sunday for Diwali" />,
        ),
      )
      .join("");
    expect(html).not.toMatch(/<img|url\(http/);
  });
});
