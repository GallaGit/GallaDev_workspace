/**
 * Seguridad de enlaces externos en el correo (doc company-email, sección 10,
 * mejoras 1 y 3). Lógica pura y cliente: extrae los enlaces del HTML ya
 * saneado, calcula su dominio real y marca los que no encajan con el
 * remitente o con el texto visible.
 */

export type LinkWarning =
  | "sender-mismatch"
  | "text-mismatch"
  | "ip-host"
  | "punycode";

export type LinkInfo = {
  href: string;
  /** Dominio real del destino (hostname en minúsculas, sin `www.`). */
  domain: string;
  /** Texto visible del enlace (vacío si es una imagen/sin texto). */
  text: string;
  warnings: LinkWarning[];
};

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "edu", "ac"]);
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;
const TEXT_URL_RE =
  /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[/?#]\S*)?$/i;

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** Dominio registrable aproximado: `mail.seur.com` → `seur.com`, `a.co.uk` → `a.co.uk`. */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];
  const keep = tld.length === 2 && SECOND_LEVEL.has(sld) ? 3 : 2;
  return labels.slice(-keep).join(".");
}

/** Dominio al que «parece» apuntar el texto visible, si es una URL/dominio. */
export function visibleTextDomain(text: string): string | null {
  const match = TEXT_URL_RE.exec(text.trim());
  return match ? match[1].toLowerCase().replace(/^www\./, "") : null;
}

export function analyzeLink(input: {
  href: string;
  text?: string | null;
  senderAddress?: string | null;
}): LinkInfo | null {
  const domain = hostOf(input.href);
  if (!domain) return null;
  const text = (input.text ?? "").replace(/\s+/g, " ").trim();
  const warnings: LinkWarning[] = [];
  const target = registrableDomain(domain);

  if (IPV4_RE.test(domain)) warnings.push("ip-host");
  if (domain.split(".").some((label) => label.startsWith("xn--"))) {
    warnings.push("punycode");
  }

  const sender = (input.senderAddress ?? "").trim().toLowerCase();
  const at = sender.lastIndexOf("@");
  if (at > 0) {
    const senderDomain = registrableDomain(sender.slice(at + 1));
    if (senderDomain !== target) warnings.push("sender-mismatch");
  }

  const shown = visibleTextDomain(text);
  if (shown && registrableDomain(shown) !== target) {
    warnings.push("text-mismatch");
  }

  return { href: input.href, domain, text, warnings };
}

/** Enlaces http(s) del HTML saneado, sin repetidos, con sus avisos. */
export function extractLinks(
  html: string | null | undefined,
  senderAddress?: string | null,
): LinkInfo[] {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const seen = new Set<string>();
  const links: LinkInfo[] = [];
  doc.querySelectorAll("a[href]").forEach((a) => {
    const href = a.getAttribute("href")?.trim() ?? "";
    const info = analyzeLink({
      href,
      text: a.textContent,
      senderAddress,
    });
    if (!info) return;
    const key = `${info.href}\n${info.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    links.push(info);
  });
  return links;
}

export function needsLinkConfirmation(link: LinkInfo): boolean {
  return link.warnings.length > 0;
}
