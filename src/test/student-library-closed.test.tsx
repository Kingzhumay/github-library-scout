import { afterEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { StudentShell } from "@/components/student/StudentShell";
import { assertLibraryLive, libraryState } from "@/lib/student-login-helpers";
import { clearStudentTab, saveStudentTab, tabOpen, visibleTab } from "@/lib/student-tabs";
import { STUDENT_LOGIN_ERRORS, studentErrorCode } from "@/lib/student-pin-share";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

afterEach(() => {
  clearStudentTab();
  void i18n.changeLanguage("en");
});

const who = { name: "Riya Sharma", library: "Gyan Library" };
const today = "2027-01-01";

describe("Step 8.7b: library suspended / plan expired", () => {
  it("same rule as SQL org_writable (suspended wins, no / past expiry = expired)", () => {
    expect(libraryState({ suspended: false, plan_expiry: "2027-01-01" }, today)).toBe("live");
    expect(libraryState({ suspended: false, plan_expiry: "2027-02-01" }, today)).toBe("live");
    expect(libraryState({ suspended: false, plan_expiry: "2026-12-31" }, today)).toBe("expired");
    expect(libraryState({ suspended: false, plan_expiry: null }, today)).toBe("expired");
    expect(libraryState({ suspended: true, plan_expiry: "2026-12-31" }, today)).toBe("suspended");
    expect(libraryState(null, today)).toBe("suspended");
  });

  it("Worker guard for Step 9–11 actions", () => {
    expect(() => assertLibraryLive("live")).not.toThrow();
    expect(() => assertLibraryLive("expired")).toThrow("LP_LIBRARY_CLOSED");
    expect(() => assertLibraryLive("suspended")).toThrow("LP_LIBRARY_CLOSED");
    expect(studentErrorCode(new Error("LP_LIBRARY_CLOSED"))).toBe("LP_LIBRARY_CLOSED");
    expect(STUDENT_LOGIN_ERRORS).toContain("LP_LIBRARY_CLOSED");
  });

  it("closed → only attendance open", () => {
    expect(tabOpen("attendance", true)).toBe(true);
    for (const t of ["seat", "checkin", "leave", "present"] as const) {
      expect(tabOpen(t, true)).toBe(false);
      expect(tabOpen(t, false)).toBe(true);
      expect(visibleTab(t, true)).toBe("attendance");
    }
  });

  it("shell shows the message and turns action tabs off", () => {
    saveStudentTab("checkin");
    render(<StudentShell who={who} moved={false} libraryState="suspended" onLogout={() => {}} />);
    expect(screen.getByRole("alert").textContent).toContain(en.x87.closed.suspended);
    expect(screen.getByRole("tabpanel", { name: en.x87.tab.attendance })).toBeTruthy();
    const seat = screen.getByRole("tab", { name: en.x87.tab.seat }) as HTMLButtonElement;
    expect(seat.disabled).toBe(true);
    fireEvent.click(seat);
    expect(screen.getByRole("tabpanel", { name: en.x87.tab.attendance })).toBeTruthy();
    expect(
      (screen.getByRole("tab", { name: en.x87.tab.attendance }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByRole("button", { name: en.x82.login.logout })).toBeTruthy();
  });

  it("expired shows its own title; live shows no message", () => {
    const { unmount } = render(
      <StudentShell who={who} moved={false} libraryState="expired" onLogout={() => {}} />,
    );
    expect(screen.getByRole("alert").textContent).toContain(en.x87.closed.expired);
    unmount();
    render(<StudentShell who={who} moved={false} libraryState="live" onLogout={() => {}} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("texts exist in en / hi / hinglish", () => {
    for (const l of [en, hi, hinglish]) {
      expect(Object.keys(l.x87.closed).sort()).toEqual(["body", "expired", "off", "suspended"]);
      expect(l.x82.err.LP_LIBRARY_CLOSED.length).toBeGreaterThan(10);
    }
  });
});
