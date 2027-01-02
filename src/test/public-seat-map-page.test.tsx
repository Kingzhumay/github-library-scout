import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@/lib/i18n";
import i18n from "i18next";
import { PublicSeatMapView } from "@/components/seatmap/PublicSeatMapView";
import { StudentShell } from "@/components/student/StudentShell";
import type { SeatMapResponse } from "@/lib/seat-map.functions";
import type { PublicSeatMap } from "@/lib/seat-map-helpers";
import {
  isBranchId,
  publicSeatMapPath,
  seatMapErrorCode,
  shiftTabs,
  shortTime,
} from "@/lib/seat-map-view";
import { calculateEstimate, createDefaultInputs } from "@/lib/estimate-calculator";
import { clearStudentTab } from "@/lib/student-tabs";
import { en } from "@/locales/en";
import { hi } from "@/locales/hi";
import { hinglish } from "@/locales/hinglish";

const fakeLoad = vi.hoisted(() => vi.fn());
vi.mock("@tanstack/react-start", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-start")>()),
  useServerFn: () => fakeLoad,
}));

afterEach(() => {
  fakeLoad.mockReset();
  clearStudentTab();
  void i18n.changeLanguage("en");
});

const BRANCH = "11111111-2222-4333-8444-555555555555";
const openMap: PublicSeatMap = {
  open: true,
  branchId: BRANCH,
  library: "Gyan Library",
  branch: "Main",
  today: "2027-01-02",
  shifts: [
    { bit: 1, name: "Morning", start: "06:00", end: "12:00" },
    { bit: 2, name: "Evening", start: "12:00", end: "18:00" },
  ],
  seats: [
    { id: "a", no: "1", taken: 0 },
    { id: "b", no: "2", taken: 1 },
    { id: "c", no: "3", taken: 3 },
  ],
};
const resp = (map: PublicSeatMap): SeatMapResponse => ({ map, builtAt: 0, cached: true });
const seat = (no: string) => screen.getByText(no).closest("li")!;

describe("Step 9.1b: public seat map page + student Seat tab", () => {
  it("helpers: error codes, link check, shift tabs", () => {
    expect(seatMapErrorCode(new Error("LP_NOT_FOUND"))).toBe("LP_NOT_FOUND");
    expect(seatMapErrorCode(new Error("x LP_RATE_LIMITED"))).toBe("LP_RATE_LIMITED");
    expect(seatMapErrorCode(new Error("LP_SEAT_MAP_FAILED"))).toBe("LP_SEAT_MAP_FAILED");
    expect(seatMapErrorCode(new TypeError("Failed to fetch"))).toBe("LP_FAILED");
    expect(isBranchId(BRANCH)).toBe(true);
    expect(isBranchId("abc")).toBe(false);
    expect(publicSeatMapPath(BRANCH)).toBe(`/map/${BRANCH}`);
    expect(shiftTabs([]).map((x) => [x.key, x.mask])).toEqual([["all", 0]]);
    expect(shiftTabs(openMap.open ? openMap.shifts : []).map((x) => [x.key, x.mask])).toEqual([
      ["s1", 1],
      ["s2", 2],
      ["full", 3],
    ]);
    expect(shortTime("06:00:00")).toBe("6:00");
  });

  it("shows free / occupied per shift; full day is the default; no names", async () => {
    const load = vi.fn().mockResolvedValue(resp(openMap));
    render(<PublicSeatMapView branchId={BRANCH} load={load} showNames />);
    await screen.findByTestId("map-library");
    expect(load).toHaveBeenCalledWith(BRANCH);
    expect(screen.getByTestId("map-library").textContent).toBe("Gyan Library");
    // Full day: only seat 1 is free.
    expect(screen.getByRole("tab", { name: en.x91b.fullDay }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(seat("1").dataset["free"]).toBe("1");
    expect(seat("2").dataset["free"]).toBe("0");
    expect(screen.getByTestId("map-free").textContent).toContain("1");
    // Evening: seat 2 (morning only) is free too.
    fireEvent.click(screen.getByRole("tab", { name: /Evening/ }));
    expect(seat("2").dataset["free"]).toBe("1");
    expect(seat("3").dataset["free"]).toBe("0");
  });

  it("closed library shows only the note, no seats", async () => {
    const closed: PublicSeatMap = { ...openMap, open: false, closed: "suspended" } as never;
    render(<PublicSeatMapView branchId={BRANCH} load={vi.fn().mockResolvedValue(resp(closed))} />);
    expect(await screen.findByText(en.x91b.closed.suspended)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("clear error text, and Refresh asks again (no polling)", async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error("LP_RATE_LIMITED"))
      .mockResolvedValue(resp(openMap));
    render(<PublicSeatMapView branchId={BRANCH} load={load} />);
    expect(await screen.findByText(en.x91b.err.LP_RATE_LIMITED)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: en.x91b.retry }));
    });
    await waitFor(() => expect(seat("1")).toBeTruthy());
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("student Seat tab shows the own branch map", async () => {
    fakeLoad.mockResolvedValue(resp(openMap));
    render(
      <StudentShell
        who={{ name: "Riya", library: "Gyan Library" }}
        moved={false}
        branchId={BRANCH}
        onLogout={() => {}}
      />,
    );
    await waitFor(() => expect(seat("1")).toBeTruthy());
    expect(fakeLoad).toHaveBeenCalledWith({ data: { branchId: BRANCH } });
    expect(screen.queryByText(en.x87.soon)).toBeNull();
  });

  it("texts in en / hi / hinglish have the same keys", () => {
    const keys = (o: object, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        v && typeof v === "object" ? keys(v as object, `${p}${k}.`) : [`${p}${k}`],
      );
    expect(keys(hi.x91b)).toEqual(keys(en.x91b));
    expect(keys(hinglish.x91b)).toEqual(keys(en.x91b));
  });

  it("estimate calculator counts the public map load", () => {
    const inputs = createDefaultInputs({
      libraries: 75,
      students: 75 * 85,
      databaseMB: 0,
      r2StorageGB: 0,
    });
    const without = calculateEstimate({
      ...inputs,
      assumptions: {
        ...inputs.assumptions,
        seatMapViewsPerStudentPerDay: 0,
        seatMapMissesPerLibraryPerDay: 0,
      },
    });
    const withMap = calculateEstimate(inputs);
    const req = (r: typeof withMap) => r.meters.find((m) => m.id === "workerRequests")!.value;
    const gb = (r: typeof withMap) => r.meters.find((m) => m.id === "bandwidth")!.value;
    expect(req(withMap) - req(without)).toBeCloseTo(75 * 85 * 2);
    expect(gb(withMap) - gb(without)).toBeCloseTo((75 * 60 * 6 * 30) / (1024 * 1024));
  });
});
