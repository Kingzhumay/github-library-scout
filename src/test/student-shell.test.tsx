import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { StudentShell } from "@/components/student/StudentShell";
import {
  DEFAULT_STUDENT_TAB,
  STUDENT_TABS,
  clearStudentTab,
  loadStudentTab,
  pickStudentTab,
  saveStudentTab,
} from "@/lib/student-tabs";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

afterEach(() => {
  clearStudentTab();
  void i18n.changeLanguage("en");
});

const who = { name: "Riya Sharma", library: "Gyan Library" };

describe("Step 8.7a: student app shell", () => {
  it("only the allowed student screens exist", () => {
    expect([...STUDENT_TABS]).toEqual(["seat", "checkin", "attendance", "leave", "present"]);
    expect(pickStudentTab("fees")).toBe(DEFAULT_STUDENT_TAB);
    expect(pickStudentTab(null)).toBe(DEFAULT_STUDENT_TAB);
    expect(pickStudentTab("leave")).toBe("leave");
  });

  it("remembers the last tab in this browser tab, cleared on logout", () => {
    saveStudentTab("attendance");
    expect(loadStudentTab()).toBe("attendance");
    clearStudentTab();
    expect(loadStudentTab()).toBe(DEFAULT_STUDENT_TAB);
  });

  it("header shows name · library and logout works", async () => {
    const onLogout = vi.fn();
    render(<StudentShell who={who} moved={false} onLogout={onLogout} />);
    expect(screen.getByTestId("student-name").textContent).toBe("Riya Sharma");
    expect(screen.getByTestId("student-library").textContent).toBe("Gyan Library");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: en.x82.login.logout }));
    });
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("five tabs; tapping one opens its coming-soon screen", () => {
    render(<StudentShell who={who} moved={false} onLogout={() => {}} />);
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(5);
    expect(screen.getByRole("tabpanel", { name: en.x87.tab.seat })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: en.x87.tab.checkin }));
    expect(screen.getByRole("tabpanel", { name: en.x87.tab.checkin })).toBeTruthy();
    expect(screen.getByText(en.x87.about.checkin)).toBeTruthy();
    expect(screen.getByText(en.x87.soon)).toBeTruthy();
    expect(loadStudentTab()).toBe("checkin");
  });

  it("shows the phone-moved note after a move", () => {
    render(<StudentShell who={who} moved onLogout={() => {}} />);
    expect(screen.getByText(en.x84.moved)).toBeTruthy();
  });

  it("texts in en / hi / hinglish have the same keys, one per tab", () => {
    const keys = (o: object): string[] =>
      Object.entries(o)
        .flatMap(([k, v]) => (typeof v === "object" ? keys(v).map((x) => `${k}.${x}`) : [k]))
        .sort();
    expect(keys(hi.x87)).toEqual(keys(en.x87));
    expect(keys(hinglish.x87)).toEqual(keys(en.x87));
    expect(Object.keys(en.x87.tab).sort()).toEqual([...STUDENT_TABS].sort());
    expect(Object.keys(en.x87.about).sort()).toEqual([...STUDENT_TABS].sort());
  });
});
