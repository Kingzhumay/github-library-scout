import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STAFF_PERMS, STAFF_PERMS_SELECT } from "@/lib/staff-helpers";

/** Step 6.6c: every query names its columns. Only the full backup may read whole rows. */
const ALLOWED_STAR = new Set(["src/lib/backup.ts"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "test" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("Step 6.6c: trimmed columns", () => {
  it('no screen query uses select("*") or an empty select()', () => {
    const root = path.resolve(__dirname, "../..");
    const bad: string[] = [];
    for (const file of sourceFiles(path.resolve(__dirname, ".."))) {
      const rel = path.relative(root, file).split(path.sep).join("/");
      const text = readFileSync(file, "utf8");
      const star = /\.select\(\s*["'`]\s*\*\s*["'`]/.test(text);
      const empty = /\.select\(\s*\)/.test(text);
      if ((star && !ALLOWED_STAR.has(rel)) || empty) bad.push(rel);
    }
    expect(bad).toEqual([]);
  });

  it("staff list reads only user, branches and the permission flags", () => {
    const cols = STAFF_PERMS_SELECT.split(", ");
    expect(cols).toEqual(["user_id", "branch_ids", ...STAFF_PERMS]);
    expect(cols).not.toContain("org_id");
    expect(STAFF_PERMS_SELECT).not.toContain("*");
  });
});
