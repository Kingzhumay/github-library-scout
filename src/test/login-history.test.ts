import { describe, expect, it } from "vitest";
import { formatChangeTime, lastPasswordChange, newestSelfChange } from "@/lib/login-history";
import { welcomeAnnouncement } from "@/lib/welcome-message";

describe("last password change (Super Admin → Logins)", () => {
  const a = "2026-12-29T10:00:00Z";
  const b = "2026-12-30T12:10:00Z";

  it("nothing known = null", () => {
    expect(lastPasswordChange(null, null)).toBeNull();
    expect(lastPasswordChange({ setAt: "junk", byOwner: false }, null)).toBeNull();
  });

  it("given by Super Admin or owner", () => {
    expect(lastPasswordChange({ setAt: a, byOwner: false }, null)).toEqual({ at: a, by: "admin" });
    expect(lastPasswordChange({ setAt: a, byOwner: true }, null)).toEqual({ at: a, by: "owner" });
  });

  it("newest wins: self change after given, or given again after self", () => {
    expect(lastPasswordChange({ setAt: a, byOwner: false }, b)).toEqual({ at: b, by: "self" });
    expect(lastPasswordChange({ setAt: b, byOwner: false }, a)).toEqual({ at: b, by: "admin" });
    expect(lastPasswordChange(null, b)).toEqual({ at: b, by: "self" });
  });

  it("keeps the newest self change per user", () => {
    const m = newestSelfChange([
      { entity_id: "u1", created_at: a },
      { entity_id: "u1", created_at: b },
      { entity_id: null, created_at: b },
      { entity_id: "u2", created_at: a },
    ]);
    expect(m.get("u1")).toBe(b);
    expect(m.get("u2")).toBe(a);
    expect(m.size).toBe(2);
  });

  it("shows full date + time in IST", () => {
    const s = formatChangeTime("2026-12-30T12:10:00Z", "en")!;
    expect(s).toContain("30 Dec 2026");
    expect(s.toLowerCase()).toContain("5:40");
    expect(formatChangeTime(null)).toBeNull();
    expect(formatChangeTime("bad")).toBeNull();
  });
});

describe("welcome message for a new library", () => {
  it("only for that library, pinned, ends after 30 days", () => {
    const now = new Date("2026-12-30T00:00:00Z");
    const w = welcomeAnnouncement("org-1", " Ravi ", "Shiv Library", now);
    expect(w.target).toBe("selected");
    expect(w.org_ids).toEqual(["org-1"]);
    expect(w.pinned).toBe(true);
    expect(w.message).toContain("Ravi ji");
    expect(w.message).toContain('"Shiv Library"');
    expect(w.expires_at).toBe("2027-01-29T00:00:00.000Z");
  });

  it("works with empty names", () => {
    const w = welcomeAnnouncement("o", "", "");
    expect(w.message).toContain("Owner ji");
    expect(w.message.length).toBeLessThanOrEqual(1000);
  });
});
