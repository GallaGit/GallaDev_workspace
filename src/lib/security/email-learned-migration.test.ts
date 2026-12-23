import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = path.resolve(process.cwd(), "supabase/migrations");
const fileName = "20261203120000_email_blocked_senders_source.sql";

describe("migración de remitentes aprendidos", () => {
  const sql = readFileSync(path.join(dir, fileName), "utf8");
  const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

  it("es posterior a las anteriores y se aplica a mano antes de desplegar", () => {
    const names = readdirSync(dir).filter((n) => n.endsWith(".sql")).sort();
    expect(names.indexOf(fileName)).toBeGreaterThan(names.indexOf("20261202120000_email_auth_rate_rules.sql"));
    expect(sql).toMatch(/Ociel/);
    expect(sql).toMatch(/ANTES DE DESPLEGAR/i);
  });

  it("añade source con 'manual' por defecto y solo manual|learned", () => {
    expect(code).toMatch(/ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'/);
    expect(code).toMatch(/CHECK \(source IN \('manual', 'learned'\)\)/);
  });
});
