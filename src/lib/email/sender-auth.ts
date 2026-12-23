/**
 * Autenticación del remitente (SPF / DKIM / DMARC) y señales de sospecha.
 * Lógica pura: la usan el webhook (para decidir Spam) y la vista del hilo.
 *
 * Fuente: la Receiving API de Resend devuelve `authentication` con el
 * resultado calculado por su servidor al recibir el correo (el remitente no
 * lo puede falsificar). Si falta (correos antiguos), se intenta la cabecera
 * `Authentication-Results`, que solo se usa como respaldo porque el emisor
 * puede inyectar una propia. Sin datos nunca cuenta como fallo.
 */

export const AUTH_VERDICTS = ["pass", "fail", "neutral", "unknown"] as const;
/** pass | fail | neutral (none/softfail/neutral) | unknown (sin datos). */
export type AuthVerdict = (typeof AUTH_VERDICTS)[number];

export type SenderAuth = {
  spf: AuthVerdict;
  dkim: AuthVerdict;
  dmarc: AuthVerdict;
  /** Dominio del Return-Path (remitente del sobre), si llegó. */
  return_path?: string | null;
};

export const NO_AUTH: SenderAuth = {
  spf: "unknown",
  dkim: "unknown",
  dmarc: "unknown",
};

function verdict(raw: unknown): AuthVerdict {
  const v = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (v === "pass") return "pass";
  if (v === "fail") return "fail";
  if (v === "gray" || v === "none" || v === "softfail" || v === "neutral") {
    return "neutral";
  }
  return "unknown";
}

function lowerHeaders(
  headers: Record<string, string> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers ?? {})) {
    if (typeof v === "string") out[k.toLowerCase()] = v;
  }
  return out;
}

/** `spf=pass ... dkim=fail ... dmarc=pass` de una cabecera Authentication-Results. */
export function parseAuthenticationResults(
  header: string | null | undefined,
): Pick<SenderAuth, "spf" | "dkim" | "dmarc"> | null {
  if (!header) return null;
  const pick = (name: string): AuthVerdict => {
    const m = new RegExp(`(?:^|[\\s;])${name}\\s*=\\s*([a-z]+)`, "i").exec(header);
    return verdict(m?.[1]);
  };
  const result = { spf: pick("spf"), dkim: pick("dkim"), dmarc: pick("dmarc") };
  return result.spf === "unknown" &&
    result.dkim === "unknown" &&
    result.dmarc === "unknown"
    ? null
    : result;
}

/** Dominio de una cabecera tipo `<a@b.com>` o `a@b.com`; null si no hay. */
export function domainOfAddress(value: string | null | undefined): string | null {
  const m = /@([a-z0-9.-]+\.[a-z]{2,})/i.exec(value ?? "");
  return m ? m[1].toLowerCase() : null;
}

/**
 * Resultado de autenticación de un correo recibido. `authentication` es el
 * campo de Resend; `headers` las cabeceras recibidas (respaldo).
 */
export function resolveSenderAuth(input: {
  authentication?: { spf?: unknown; dkim?: unknown; dmarc?: unknown } | null;
  headers?: Record<string, string> | null;
}): SenderAuth {
  const headers = lowerHeaders(input.headers);
  const returnPath = domainOfAddress(headers["return-path"]);
  const a = input.authentication;
  if (a && typeof a === "object") {
    const res = { spf: verdict(a.spf), dkim: verdict(a.dkim), dmarc: verdict(a.dmarc) };
    if (res.spf !== "unknown" || res.dkim !== "unknown" || res.dmarc !== "unknown") {
      return { ...res, return_path: returnPath };
    }
  }
  const fromHeader = parseAuthenticationResults(headers["authentication-results"]);
  return fromHeader
    ? { ...fromHeader, return_path: returnPath }
    : { ...NO_AUTH, return_path: returnPath };
}

/** Normaliza lo guardado en BD (jsonb) a un SenderAuth; sin datos si no es válido. */
export function senderAuthFromStored(raw: unknown): SenderAuth {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return NO_AUTH;
  const o = raw as Record<string, unknown>;
  const v = (x: unknown): AuthVerdict =>
    (AUTH_VERDICTS as readonly unknown[]).includes(x) ? (x as AuthVerdict) : "unknown";
  return {
    spf: v(o.spf),
    dkim: v(o.dkim),
    dmarc: v(o.dmarc),
    return_path: typeof o.return_path === "string" ? o.return_path : null,
  };
}

/** Direcciones de Reply-To (campo de Resend o cabecera). */
export function resolveReplyTo(input: {
  replyTo?: string[] | null;
  headers?: Record<string, string> | null;
}): string[] {
  const list =
    input.replyTo && input.replyTo.length > 0
      ? input.replyTo
      : (lowerHeaders(input.headers)["reply-to"] ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
  const out: string[] = [];
  for (const item of list) {
    const m = /<([^>]+)>/.exec(item);
    const addr = (m ? m[1] : item).trim().toLowerCase();
    if (addr.includes("@") && !out.includes(addr)) out.push(addr);
  }
  return out;
}

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);

/** Dominio organizativo aproximado (sin lista pública de sufijos): example.co.uk, example.com. */
export function orgDomain(domain: string): string {
  const labels = domain.toLowerCase().split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];
  const keep = tld.length === 2 && SECOND_LEVEL.has(sld) ? 3 : 2;
  return labels.slice(-keep).join(".");
}

/** Mismo dominio organizativo (alineación relajada, como DMARC). */
export function sameOrgDomain(a: string | null, b: string | null): boolean {
  return !!a && !!b && orgDomain(a) === orgDomain(b);
}

export const SUSPICION_REASONS = [
  "spf-fail",
  "dkim-fail",
  "dmarc-fail",
  "from-misaligned",
  "reply-to-mismatch",
] as const;
export type SuspicionReason = (typeof SUSPICION_REASONS)[number];

export type SenderAssessment = {
  suspicious: boolean;
  reasons: SuspicionReason[];
  /** true si no hay ningún dato de autenticación (nunca es un fallo). */
  noData: boolean;
};

/**
 * Señales de sospecha:
 * - SPF, DKIM o DMARC en `fail`.
 * - Remitente no alineado: el Return-Path es de otro dominio y DKIM no pasa
 *   (con DKIM alineado, un servicio de envío legítimo no es sospechoso).
 * - Reply-To de otro dominio que el From.
 * `neutral` y `unknown` no cuentan.
 */
export function assessSender(input: {
  fromAddress: string;
  replyTo?: string[] | null;
  auth?: SenderAuth | null;
}): SenderAssessment {
  const auth = input.auth ?? NO_AUTH;
  const reasons: SuspicionReason[] = [];
  if (auth.spf === "fail") reasons.push("spf-fail");
  if (auth.dkim === "fail") reasons.push("dkim-fail");
  if (auth.dmarc === "fail") reasons.push("dmarc-fail");

  const fromDomain = domainOfAddress(input.fromAddress);
  if (
    fromDomain &&
    auth.return_path &&
    auth.dmarc !== "pass" &&
    auth.dkim !== "pass" &&
    !sameOrgDomain(fromDomain, auth.return_path)
  ) {
    reasons.push("from-misaligned");
  }
  if (
    fromDomain &&
    (input.replyTo ?? []).some((r) => {
      const d = domainOfAddress(r);
      return d !== null && !sameOrgDomain(fromDomain, d);
    })
  ) {
    reasons.push("reply-to-mismatch");
  }
  return {
    suspicious: reasons.length > 0,
    reasons,
    noData: auth.spf === "unknown" && auth.dkim === "unknown" && auth.dmarc === "unknown",
  };
}

/** Un DMARC en fail manda el correo a Spam (no se descarta). */
export function shouldSpamForAuth(auth: SenderAuth): boolean {
  return auth.dmarc === "fail";
}
