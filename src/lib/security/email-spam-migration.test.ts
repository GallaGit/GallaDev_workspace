import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const fileName = "20261201120000_email_spam_blocked_senders.sql";

describe("migración de Spam y remitentes bloqueados", () => {
  const sql = readFileSync(path.join(migrationsDir, fileName), "utf8");
  const code = sql
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  it("es el archivo más reciente y no reescribe migraciones anteriores", () => {
    const names = readdirSync(migrationsDir).filter((n) => n.endsWith(".sql")).sort();
    expect(names[names.length - 1]).toBe(fileName);
  });

  it("indica que se aplica a mano antes de desplegar", () => {
    expect(sql).toMatch(/Ociel/);
    expect(sql).toMatch(/SQL Editor/i);
    expect(sql).toMatch(/ANTES DE DESPLEGAR/i);
  });

  it("añade spam_at a email_threads", () => {
    expect(code).toMatch(/ADD COLUMN IF NOT EXISTS spam_at timestamptz/);
  });

  it("crea email_blocked_senders con RLS forzada para Admin y Seller", () => {
    expect(code).toMatch(/CREATE TABLE IF NOT EXISTS public\.email_blocked_senders/);
    expect(code).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(code).toMatch(/FORCE ROW LEVEL SECURITY/);
    expect(code).toMatch(/REVOKE ALL ON public\.email_blocked_senders FROM PUBLIC, anon/);
    expect(code.match(/current_app_role\(\) IN \('Admin', 'Seller'\)/g)).toHaveLength(3);
    expect(code).not.toMatch(/TO anon/);
  });

  it("purga el spam de más de 30 días solo para service_role", () => {
    expect(code).toMatch(/purge_expired_spam_threads/);
    expect(code).toMatch(/spam_at < now\(\) - interval '30 days'/);
    expect(code).toMatch(/REVOKE ALL ON FUNCTION public\.purge_expired_spam_threads\(boolean\)\s+FROM PUBLIC, anon, authenticated/);
    expect(code).toMatch(/GRANT EXECUTE ON FUNCTION public\.purge_expired_spam_threads\(boolean\)\s+TO service_role/);
    expect(code).toMatch(/COALESCE\(dry_run, true\)/);
  });
});
