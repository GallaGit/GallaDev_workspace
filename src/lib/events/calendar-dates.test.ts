import { describe, expect, it } from "vitest";
import {
  addMonths,
  computeRange,
  madridParts,
  madridToIso,
  shiftAnchor,
  startOfWeek,
} from "./calendar-dates";

describe("calendar-dates", () => {
  it("convierte hora de Madrid a UTC con horario de invierno y verano", () => {
    expect(madridToIso("2026-12-30", "10:00")).toBe("2026-12-30T09:00:00.000Z");
    expect(madridToIso("2026-07-15", "10:00")).toBe("2026-07-15T08:00:00.000Z");
  });

  it("10:00 sigue siendo 10:00 tras el cambio de hora (29 mar 2026)", () => {
    expect(madridToIso("2026-03-28", "10:00")).toBe("2026-03-28T09:00:00.000Z");
    expect(madridToIso("2026-03-30", "10:00")).toBe("2026-03-30T08:00:00.000Z");
  });

  it("ida y vuelta", () => {
    expect(madridParts("2026-12-30T09:00:00.000Z")).toEqual({ date: "2026-12-30", time: "10:00" });
    expect(madridParts("2026-12-30T23:30:00.000Z")).toEqual({ date: "2026-12-31", time: "00:30" });
  });

  it("la semana empieza en lunes", () => {
    expect(startOfWeek("2026-12-26")).toBe("2026-12-21");
    expect(startOfWeek("2026-12-21")).toBe("2026-12-21");
  });

  it("rango de mes: semanas completas lunes-domingo", () => {
    const r = computeRange("month", "2026-12-15");
    expect(r.firstDay).toBe("2026-11-30");
    expect(r.lastDay).toBe("2027-01-03");
    expect(r.days).toHaveLength(35);
    expect(r.fromIso).toBe("2026-11-29T23:00:00.000Z");
    expect(r.toIso).toBe("2027-01-03T23:00:00.000Z");
  });

  it("rangos de semana, día y agenda", () => {
    expect(computeRange("week", "2026-12-26").days).toHaveLength(7);
    expect(computeRange("day", "2026-12-26").days).toEqual(["2026-12-26"]);
    expect(computeRange("agenda", "2026-12-26").days).toHaveLength(30);
  });

  it("navegación", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(shiftAnchor("week", "2026-12-26", 1)).toBe("2027-01-02");
    expect(shiftAnchor("month", "2026-12-15", -1)).toBe("2026-11-15");
    expect(shiftAnchor("day", "2026-12-26", -1)).toBe("2026-12-25");
  });
});
