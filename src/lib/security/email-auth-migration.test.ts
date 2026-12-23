import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const fileName = "20261202120000_email_auth_rate_rules.sql";

describe("migración de autenticación, límite y reglas de Correo", () => {
  const sql = readFileSync(path.join(migrationsDir, fileName), "utf8");
  const code = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("existe y va después del Bloque 1", () => {
    const names = readdirSync(migrationsDir).filter((n) => n.endsWith(".sql")).sort();
    expect(names.indexOf(fileName)).toBeGreaterThan(
      names.indexOf("20261201120000_email_spam_blocked_senders.sql"),
    );
    expect(names).toContain("20261201120000_email_spam_blocked_senders.sql");
  });

  it("indica que se aplica a mano antes de desplegar", () => {
    expect(sql).toMatch(/Ociel/);
    expect(sql).toMatch(/SQL Editor/i);
    expect(sql).toMatch(/ANTES DE DESPLEGAR/i);
  });

  it("añade auth_results y reply_to_addresses a email_messages", () => {
    expect(code).toMatch(/ADD COLUMN IF NOT EXISTS auth_results jsonb/);
    expect(code).toMatch(/ADD COLUMN IF NOT EXISTS reply_to_addresses text\[\]/);
  });

  it("email_filter_rules: RLS forzada para Admin y Seller, igual que los bloqueos", () => {
    expect(code).toMatch(/CREATE TABLE IF NOT EXISTS public\.email_filter_rules/);
    expect(code).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(code).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(code).toMatch(/REVOKE ALL ON public\.email_filter_rules FROM PUBLIC, anon/);
    expect(code.match(/current_app_role\(\) IN \('Admin', 'Seller'\)/g)).toHaveLength(5);
    expect(code).not.toMatch(/TO anon/);
    expect(code).toMatch(/action IN \('spam', 'trash'\)/);
    expect(code).toMatch(/field IN \('sender', 'domain', 'subject'\)/);
  });

  it("crea los índices del límite por remitente", () => {
    expect(code).toMatch(/idx_email_messages_inbound_sender_time/);
  });
});
