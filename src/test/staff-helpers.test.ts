import { describe, expect, it } from "vitest";
import {
  ALL_PERMS,
  NO_PERMS,
  branchSummary,
  createStaffInput,
  effectivePerms,
  generateStaffPassword,
  mobileFromEmail,
  planAllowsStaff,
  staffEmail,
  staffErrorCode,
} from "@/lib/staff-helpers";
import { ownerTabs } from "@/lib/nav";
import { seatsForMove } from "@/lib/seat-helpers";
import { invoiceAmount, invoiceDate, invoiceFileName } from "@/lib/invoice-pdf";

describe("staff helpers", () => {
  it("owners get everything, staff get their row, others nothing", () => {
    expect(effectivePerms("owner", null)).toEqual(ALL_PERMS);
    expect(effectivePerms("staff", null)).toEqual(NO_PERMS);
    expect(effectivePerms("staff", { can_collect_fees: true })).toEqual({
      ...NO_PERMS,
      can_collect_fees: true,
    });
    expect(effectivePerms("super_admin", { can_view_seats: true })).toEqual(NO_PERMS);
  });

  it("plan must include staff exactly", () => {
    expect(planAllowsStaff({ staff: true })).toBe(true);
    expect(planAllowsStaff({ staff: false })).toBe(false);
    expect(planAllowsStaff({})).toBe(false);
    expect(planAllowsStaff(null)).toBe(false);
  });

  it("maps mobile to login email and back", () => {
    expect(staffEmail("9876543210")).toBe("9876543210@librarypro.app");
    expect(mobileFromEmail("9876543210@librarypro.app")).toBe("9876543210");
    expect(mobileFromEmail("someone@gmail.com")).toBe("");
  });

  it("summarises branches", () => {
    const b = [
      { id: "a", name: "Main" },
      { id: "b", name: "Second" },
    ];
    expect(branchSummary(["a", "b"], b)).toEqual({ all: true, names: ["Main", "Second"] });
    expect(branchSummary(["b"], b)).toEqual({ all: false, names: ["Second"] });
  });

  it("validates input and makes Staff@ passwords", () => {
    const ok = createStaffInput.safeParse({
      accessToken: "x",
      mobile: "9876543210",
      branchIds: ["5f0c9b5e-4a51-4c38-9a4f-1d2b6c3e7a90"],
      perms: { ...NO_PERMS },
    });
    expect(ok.success).toBe(true);
    expect(createStaffInput.safeParse({ ...ok.data, mobile: "12345" }).success).toBe(false);
    expect(createStaffInput.safeParse({ ...ok.data, branchIds: [] }).success).toBe(false);
    expect(generateStaffPassword()).toMatch(/^Staff@\d{5}$/);
    expect(staffErrorCode(new Error("LP_DUPLICATE_MOBILE: x"))).toBe("LP_DUPLICATE_MOBILE");
    expect(staffErrorCode("boom")).toBe("LP_FAILED");
  });

  it("hides tabs staff may not use", () => {
    const tabs = ownerTabs(0, { fees: false, analytics: false }).map((t) => t.to);
    expect(tabs).not.toContain("/app/fees");
    expect(tabs).not.toContain("/app/analytics");
    expect(ownerTabs(0).map((t) => t.to)).toContain("/app/analytics");
  });
});

describe("seat move and invoice helpers", () => {
  const seats = [
    { id: "s1", seat_no: "1" },
    { id: "s2", seat_no: "2" },
    { id: "s10", seat_no: "10" },
  ];
  const moving = {
    id: "b1",
    seat_id: "s1",
    slot_mask: 1,
    start_date: "2026-12-01",
    end_date: "2026-12-31",
  };

  it("lists only seats free for the same shift and dates", () => {
    const bookings = [
      { ...moving, student: null },
      {
        id: "b2",
        seat_id: "s2",
        slot_mask: 1,
        start_date: "2026-12-10",
        end_date: "2027-01-09",
        student: null,
      },
      {
        id: "b3",
        seat_id: "s10",
        slot_mask: 4,
        start_date: "2026-12-01",
        end_date: "2026-12-31",
        student: null,
      },
    ];
    expect(seatsForMove(seats, bookings, moving).map((s) => s.id)).toEqual(["s10"]);
  });

  it("formats invoice values", () => {
    expect(invoiceDate("2026-12-25")).toBe("25 Dec 2026");
    expect(invoiceAmount(1200)).toBe("Rs. 1,200");
    expect(invoiceAmount(125000.5)).toBe("Rs. 1,25,000.50");
    expect(invoiceFileName({ invoiceNo: "LIB1-0007", paidOn: "2026-12-25" })).toBe(
      "Invoice-LIB1-0007.pdf",
    );
  });
});

describe("staffPhotoKeys", () => {
  it("keeps staff photos inside the library's own folder", async () => {
    const { staffPhotoKeys } = await import("@/lib/staff-helpers");
    const k = staffPhotoKeys("org-1", "user-1");
    expect(k.photo).toBe("org-1/staff/user-1.webp");
    expect(k.thumb).toBe("org-1/staff/user-1_thumb.webp");
  });
});
