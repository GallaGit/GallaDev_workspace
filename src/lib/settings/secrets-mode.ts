export const SECRETS_ENV_ONLY_ERROR_CODE = "SECRETS_MANAGED_BY_ENV";

export const SECRETS_ENV_ONLY_MESSAGE =
  "Las API keys se gestionan solo con variables de entorno en el servidor";

/**
 * True cuando las API keys deben salir solo de variables de entorno:
 * producción o cualquier entorno Vercel. `SETTINGS_SECRETS_FROM_FILE=true`
 * permite usar el archivo local, pero nunca dentro de Vercel.
 */
export function secretsFromEnvOnly(): boolean {
  if (process.env.VERCEL_ENV) return true;
  if (process.env.SETTINGS_SECRETS_FROM_FILE?.trim().toLowerCase() === "true") {
    return false;
  }
  return process.env.NODE_ENV === "production";
}

export function patchHasApiKey(patch: unknown): boolean {
  if (typeof patch !== "object" || patch === null) return false;
  const p = patch as {
    ai?: { apiKey?: unknown } | null;
    serpapi?: { apiKey?: unknown } | null;
  };
  return (
    (typeof p.ai === "object" && p.ai !== null && "apiKey" in p.ai) ||
    (typeof p.serpapi === "object" && p.serpapi !== null && "apiKey" in p.serpapi)
  );
}

export class SecretsManagedByEnvError extends Error {
  readonly code = SECRETS_ENV_ONLY_ERROR_CODE;
  constructor() {
    super(SECRETS_ENV_ONLY_MESSAGE);
    this.name = "SecretsManagedByEnvError";
  }
}
