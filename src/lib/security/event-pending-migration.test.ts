import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20261226120000_event_pending_booking.sql"),
  "utf8",
);

describe("migración event pending + booking", () => {
  it("añade pending antes de scheduled", () => {
    expect(sql).toMatch(
      /ALTER TYPE public\.event_status ADD VALUE IF NOT EXISTS 'pending' BEFORE 'scheduled'/,
    );
  });

  it("columnas de cita web con CHECK", () => {
    expect(sql).toMatch(/booking_kind text NULL[\s\S]*'call', 'follow_up', 'other'/);
    expect(sql).toMatch(/booking_format text NULL[\s\S]*'video', 'audio', 'other'/);
    expect(sql).toMatch(/booking_notes text NULL[\s\S]*length\(booking_notes\) <= 250/);
    expect(sql).toMatch(/source text NOT NULL DEFAULT 'workspace'[\s\S]*'workspace', 'landing'/);
  });

  it("fija search_path en events_guard_update y conserva la regla", () => {
    const fn = sql.slice(sql.indexOf("events_guard_update()"));
    expect(fn).toMatch(/SET search_path = public/);
    expect(fn).toMatch(/created_by is immutable/);
  });

  it("no toca RLS ni usa pending en la misma transacción", () => {
    expect(sql).not.toMatch(/POLICY|ROW LEVEL SECURITY|GRANT|REVOKE/);
    expect(sql.replace(/--.*$/gm, "")).not.toMatch(/DEFAULT 'pending'|= 'pending'/);
  });
});
