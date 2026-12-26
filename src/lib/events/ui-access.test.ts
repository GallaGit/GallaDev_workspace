import { describe, expect, it } from "vitest";
import { canCreateEvents, canEditEventInUi, canViewCalendar } from "./ui-access";

describe("ui-access", () => {
  it("quién ve el calendario", () => {
    expect(["Admin", "Seller", "Viewer"].map((r) => canViewCalendar(r as never))).toEqual([true, true, true]);
    expect(canViewCalendar(null)).toBe(false);
    expect(canViewCalendar("Dev" as never)).toBe(false);
  });

  it("quién crea", () => {
    expect(canCreateEvents("Admin")).toBe(true);
    expect(canCreateEvents("Seller")).toBe(true);
    expect(canCreateEvents("Viewer")).toBe(false);
    expect(canCreateEvents(null)).toBe(false);
  });

  it("quién edita", () => {
    const withLead = { leadId: "l", createdBy: "x" };
    const internal = { leadId: null, createdBy: "me" };
    expect(canEditEventInUi("Admin", "a", internal)).toBe(true);
    expect(canEditEventInUi("Seller", "me", withLead)).toBe(true);
    expect(canEditEventInUi("Seller", "me", internal)).toBe(true);
    expect(canEditEventInUi("Seller", "other", internal)).toBe(false);
    expect(canEditEventInUi("Viewer", "me", withLead)).toBe(false);
    expect(canEditEventInUi(null, null, withLead)).toBe(false);
  });
});
