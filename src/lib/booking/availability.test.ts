import { describe, expect, it } from "vitest";
import {
  generateSlots,
  isWithinOpeningHours,
  validateRange,
  type BusyInterval,
} from "./availability";

// Lunes 28/12/2026 08:00 Madrid (CET, UTC+1).
const NOW = new Date("2026-12-28T07:00:00.000Z");

function labels(slots: { label: string }[]) {
  return slots.map((s) => s.label);
}

describe("generateSlots", () => {
  it("respeta L–V, pausa 14:00–16:00 y que el hueco quepa en el bloque", () => {
    const slots = generateSlots({ from: "2026-12-29", to: "2026-12-29", duration: 30, busy: [], now: NOW });
    const l = labels(slots);
    expect(l[0]).toBe("09:00");
    expect(l).toContain("13:30");
    expect(l).not.toContain("14:00");
    expect(l).not.toContain("15:30");
    expect(l).toContain("16:00");
    expect(l.at(-1)).toBe("18:30");
    expect(slots[0]).toMatchObject({
      startsAt: "2026-12-29T08:00:00.000Z",
      endsAt: "2026-12-29T08:30:00.000Z",
      date: "2026-12-29",
    });
  });

  it("60 min no desborda el bloque y 15 min usa rejilla de 15", () => {
    const l60 = labels(generateSlots({ from: "2026-12-29", to: "2026-12-29", duration: 60, busy: [], now: NOW }));
    expect(l60).toContain("13:00");
    expect(l60).not.toContain("13:30");
    expect(l60.at(-1)).toBe("18:00");
    const l15 = labels(generateSlots({ from: "2026-12-29", to: "2026-12-29", duration: 15, busy: [], now: NOW }));
    expect(l15).toContain("09:15");
    expect(l15).toContain("13:45");
    expect(l15).not.toContain("14:00");
  });

  it("omite fines de semana", () => {
    expect(generateSlots({ from: "2026-12-26", to: "2026-12-27", duration: 30, busy: [], now: NOW })).toEqual([]);
    const week = generateSlots({ from: "2026-12-28", to: "2027-01-03", duration: 30, busy: [], now: NOW });
    expect(new Set(week.map((s) => s.date))).toEqual(
      new Set(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"]),
    );
  });

  it("aplica antelación mínima de 2 h", () => {
    const l = labels(generateSlots({ from: "2026-12-28", to: "2026-12-28", duration: 30, busy: [], now: NOW }));
    expect(l[0]).toBe("10:00");
    expect(l).not.toContain("09:30");
  });

  it("excluye solapes con eventos (scheduled/pending ya filtrados) y deja los adyacentes", () => {
    const busy: BusyInterval[] = [
      { startsAt: "2026-12-29T08:30:00.000Z", endsAt: "2026-12-29T09:15:00.000Z" }, // 09:30–10:15
    ];
    const l = labels(generateSlots({ from: "2026-12-29", to: "2026-12-29", duration: 30, busy, now: NOW }));
    expect(l).toContain("09:00");
    expect(l).not.toContain("09:30");
    expect(l).not.toContain("10:00");
    expect(l).toContain("10:30");
  });

  it("DST: usa hora de pared de Madrid en verano (UTC+2)", () => {
    const slots = generateSlots({ from: "2027-07-06", to: "2027-07-06", duration: 30, busy: [], now: NOW });
    expect(slots[0].startsAt).toBe("2027-07-06T07:00:00.000Z");
  });

  it("solo expone startsAt, endsAt, date y label", () => {
    const [s] = generateSlots({ from: "2026-12-29", to: "2026-12-29", duration: 30, busy: [], now: NOW });
    expect(Object.keys(s).sort()).toEqual(["date", "endsAt", "label", "startsAt"]);
  });
});

describe("validateRange", () => {
  it("valida formato, orden, pasado y máximo 31 días", () => {
    expect(validateRange("2026-12-28", "2026-12-29", NOW)).toEqual({ ok: true, from: "2026-12-28", to: "2026-12-29" });
    expect(validateRange("2026-12-28", "2027-01-27", NOW).ok).toBe(true); // 31 días
    expect(validateRange("2026-12-28", "2027-01-28", NOW).ok).toBe(false); // 32
    expect(validateRange("2026-12-27", "2026-12-29", NOW).ok).toBe(false); // pasado
    expect(validateRange("2026-12-30", "2026-12-29", NOW).ok).toBe(false);
    expect(validateRange("2026-02-30", "2026-03-01", NOW).ok).toBe(false);
    expect(validateRange(null, "2026-12-29", NOW).ok).toBe(false);
    expect(validateRange("28/12/2026", "2026-12-29", NOW).ok).toBe(false);
  });
});

describe("isWithinOpeningHours", () => {
  it("acepta inicios del horario y rechaza pausa, fin de semana y desbordes", () => {
    expect(isWithinOpeningHours("2026-12-29T09:00:00+01:00", 30)).toBe(true);
    expect(isWithinOpeningHours("2026-12-29T13:30:00+01:00", 30)).toBe(true);
    expect(isWithinOpeningHours("2026-12-29T13:30:00+01:00", 60)).toBe(false);
    expect(isWithinOpeningHours("2026-12-29T14:00:00+01:00", 30)).toBe(false);
    expect(isWithinOpeningHours("2026-12-29T15:00:00+01:00", 30)).toBe(false);
    expect(isWithinOpeningHours("2026-12-29T08:30:00+01:00", 30)).toBe(false);
    expect(isWithinOpeningHours("2026-12-26T10:00:00+01:00", 30)).toBe(false);
    expect(isWithinOpeningHours("2026-12-29T10:10:00+01:00", 30)).toBe(false);
    expect(isWithinOpeningHours("2026-12-29T10:15:00+01:00", 15)).toBe(true);
    expect(isWithinOpeningHours("2026-12-29T08:00:00Z", 30)).toBe(true); // 09:00 Madrid
  });
});
