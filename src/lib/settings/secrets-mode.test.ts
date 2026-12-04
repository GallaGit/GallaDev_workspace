import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsService } from "./service";
import { SecretsManagedByEnvError, secretsFromEnvOnly } from "./secrets-mode";
import { toPublicSettings } from "./public";

const FILE_AI = "fake-file-ai-0000";
const FILE_SERP = "fake-file-serp-0000";
const ENV_AI = "fake-env-ai-1111";
const ENV_SERP = "fake-env-serp-1111";
const ENV_KEYS = [
  "VERCEL_ENV",
  "SETTINGS_SECRETS_FROM_FILE",
  "GROQ_API_KEY",
  "AI_API_KEY",
  "SERPAPI_API_KEY",
  "SERP_API_KEY",
];

let dir: string;
let file: string;

function seedFile() {
  writeFileSync(
    file,
    JSON.stringify({ ai: { apiKey: FILE_AI }, serpapi: { apiKey: FILE_SERP } }),
  );
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "settings-"));
  file = path.join(dir, "settings.local.json");
  for (const k of ENV_KEYS) vi.stubEnv(k, "");
  vi.stubEnv("GROQ_API_KEY", ENV_AI);
  vi.stubEnv("SERPAPI_API_KEY", ENV_SERP);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("secretsFromEnvOnly", () => {
  it("es true en producción y falso en desarrollo", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(secretsFromEnvOnly()).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    expect(secretsFromEnvOnly()).toBe(false);
  });

  it("override por archivo funciona en producción fuera de Vercel", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SETTINGS_SECRETS_FROM_FILE", "true");
    expect(secretsFromEnvOnly()).toBe(false);
  });

  it("VERCEL_ENV fuerza modo solo env aunque haya override", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("SETTINGS_SECRETS_FROM_FILE", "true");
    expect(secretsFromEnvOnly()).toBe(true);
  });
});

describe("producción", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "production"));

  it("ignora las keys del archivo y usa env", () => {
    seedFile();
    const raw = new SettingsService(file).getRaw();
    expect(raw.ai.apiKey).toEqual({ value: ENV_AI, source: "env" });
    expect(raw.serpapi.apiKey).toEqual({ value: ENV_SERP, source: "env" });
  });

  it("source none si no hay env", () => {
    seedFile();
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("SERPAPI_API_KEY", "");
    const raw = new SettingsService(file).getRaw();
    expect(raw.ai.apiKey).toEqual({ value: "", source: "none" });
    expect(raw.serpapi.apiKey.source).toBe("none");
  });

  it("rechaza un patch con apiKey sin filtrar el valor", () => {
    const svc = new SettingsService(file);
    let error: unknown;
    try {
      svc.patch({ ai: { apiKey: "fake-new-key-9999" } });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SecretsManagedByEnvError);
    expect((error as SecretsManagedByEnvError).code).toBe(
      "SECRETS_MANAGED_BY_ENV",
    );
    expect((error as Error).message).not.toContain("fake-new-key-9999");
    expect(() => svc.patch({ serpapi: { apiKey: "" } })).toThrow(
      SecretsManagedByEnvError,
    );
  });

  it("provider y model siguen editables y no se escriben keys", () => {
    seedFile();
    const svc = new SettingsService(file);
    const raw = svc.patch({ ai: { model: "fake-model" } });
    expect(raw.ai.model.value).toBe("fake-model");
    const written = readFileSync(file, "utf8");
    expect(written).not.toContain(FILE_AI);
    expect(written).not.toContain(FILE_SERP);
    svc.setConnection("ai", { status: "ok", lastSyncedAt: null, lastError: null });
    expect(readFileSync(file, "utf8")).not.toContain("apiKey");
  });

  it("expone secretsManagedByEnv en los ajustes públicos", () => {
    const pub = toPublicSettings(new SettingsService(file).getRaw());
    expect(pub.secretsManagedByEnv).toBe(true);
    expect(JSON.stringify(pub)).not.toContain(ENV_AI);
  });
});

describe("desarrollo", () => {
  beforeEach(() => vi.stubEnv("NODE_ENV", "development"));

  it("el archivo tiene prioridad sobre env", () => {
    seedFile();
    const raw = new SettingsService(file).getRaw();
    expect(raw.ai.apiKey).toEqual({ value: FILE_AI, source: "file" });
    expect(raw.serpapi.apiKey.source).toBe("file");
  });

  it("acepta y guarda keys en el patch", () => {
    const svc = new SettingsService(file);
    const raw = svc.patch({ ai: { apiKey: "fake-dev-key-2222" } });
    expect(raw.ai.apiKey.source).toBe("file");
    expect(readFileSync(file, "utf8")).toContain("fake-dev-key-2222");
    expect(toPublicSettings(raw).secretsManagedByEnv).toBe(false);
  });
});
