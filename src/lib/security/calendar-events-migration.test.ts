import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20261225120000_calendar_events.sql"),
  "utf8",
);

function policy(name: string): string {
  const start = sql.indexOf(`CREATE POLICY "${name}"`);
  expect(start).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf(";\n", start));
}

describe("migración calendar events", () => {
  it("tablas con RLS forzada y anon sin acceso", () => {
    expect(sql).toMatch(/ALTER TABLE public\.events FORCE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/ALTER TABLE public\.event_attendees FORCE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/REVOKE ALL ON public\.events, public\.event_attendees FROM anon/);
  });

  it("estado por defecto scheduled, lead_id nullable y tipos esperados", () => {
    expect(sql).toMatch(/status\s+public\.event_status NOT NULL DEFAULT 'scheduled'/);
    expect(sql).toMatch(/lead_id\s+uuid NULL/);
    expect(sql).toMatch(/'call', 'meeting', 'other'/);
    expect(sql).toMatch(/'scheduled', 'done', 'canceled', 'no_show'/);
  });

  it("Seller solo accede a eventos de sus leads", () => {
    expect(policy("events_select")).toMatch(/l\.responsable = auth\.uid\(\)/);
    expect(policy("events_select")).toMatch(/current_app_role\(\) = 'Viewer'/);
    expect(policy("events_insert")).toMatch(/l\.responsable = auth\.uid\(\)/);
    expect(policy("events_update")).toMatch(/l\.responsable = auth\.uid\(\)/);
  });

  it("Viewer no escribe", () => {
    for (const p of ["events_insert", "events_update", "events_delete", "event_attendees_insert"]) {
      expect(policy(p)).not.toMatch(/Viewer/);
    }
    expect(sql).not.toMatch(/GRANT[^;]*UPDATE[^;]*event_attendees TO authenticated/);
  });

  it("Dev no aparece en ninguna policy (sin acceso, D5)", () => {
    expect(sql).not.toMatch(/'Dev'/);
  });

  it("reuniones sin lead: creador y asistentes Seller, y Admin", () => {
    expect(policy("events_select")).toMatch(/created_by = auth\.uid\(\) OR public\.is_event_attendee\(id\)/);
  });

  it("trigger de asistentes exige Admin/Seller con acceso al lead", () => {
    expect(sql).toMatch(/BEFORE INSERT OR UPDATE ON public\.event_attendees/);
    expect(sql).toMatch(/p\.role = 'Admin'/);
    expect(sql).toMatch(/l\.responsable = p_user_id/);
    expect(sql).toMatch(/AFTER UPDATE OF lead_id ON public\.events/);
  });
});
