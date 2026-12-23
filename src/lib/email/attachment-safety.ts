/**
 * Clasificación de adjuntos de entrada. El buzón no tiene antivirus: se
 * bloquean por extensión (incluidas las dobles y las que se esconden tras
 * caracteres de control) y por tipo declarado, y se avisa con los archivos
 * comprimidos. Lógica pura, sin dependencias: la usan la API (que lo exige) y
 * la UI (que lo explica).
 */

export type AttachmentSafety =
  | { level: "ok" }
  | { level: "archive" }
  | { level: "blocked"; reason: BlockedReason };

export type BlockedReason =
  | "extension"
  | "double-extension"
  | "content-type"
  | "hidden-characters";

export const DANGEROUS_EXTENSIONS: ReadonlySet<string> = new Set([
  // Ejecutables y scripts
  "exe", "com", "scr", "pif", "msi", "msp", "dll", "cpl", "jar", "apk",
  "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta",
  "lnk", "reg", "sh", "app", "dmg",
  // Imágenes de disco
  "iso", "img", "vhd", "vhdx",
  // Web activa
  "html", "htm", "xhtml", "svg",
  // Office con macros
  "docm", "xlsm", "pptm", "dotm", "xltm", "potm", "ppsm", "sldm", "xlam", "ppam",
]);

export const ARCHIVE_EXTENSIONS: ReadonlySet<string> = new Set([
  "zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz",
]);

const ARCHIVE_TYPES = new Set([
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.rar",
  "application/x-rar-compressed",
  "application/x-7z-compressed",
  "application/gzip",
  "application/x-tar",
]);

/** Tipos MIME declarados que equivalen a código ejecutable o web activa. */
const DANGEROUS_TYPES = new Set([
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-msdos-program",
  "application/vnd.microsoft.portable-executable",
  "application/x-msi",
  "application/x-sh",
  "application/x-bat",
  "application/javascript",
  "application/x-javascript",
  "text/javascript",
  "application/x-java-archive",
  "application/java-archive",
  "application/x-iso9660-image",
  "application/x-apple-diskimage",
  "application/hta",
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/vnd.ms-word.document.macroenabled.12",
  "application/vnd.ms-excel.sheet.macroenabled.12",
  "application/vnd.ms-powerpoint.presentation.macroenabled.12",
]);

/** `empresa.com.pdf` o `app.v2.pdf` son nombres normales: no cuentan como doble extensión. */
const MIDDLE_SEGMENT_EXEMPT: ReadonlySet<string> = new Set(["com", "app", "sh", "img"]);

// Controles bidireccionales (RLO esconde la extensión real), cero-ancho y NUL.
const HIDDEN_CHARS_RE = /[\u0000-\u001f\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/;

function baseType(contentType: string | null | undefined): string {
  return (contentType ?? "").split(";")[0].trim().toLowerCase();
}

/** Segmentos tras el primer punto, sin espacios ni puntos finales (`a.exe .`). */
function extensionsOf(filename: string): string[] {
  const name = filename.trim().replace(/[\s.]+$/, "");
  const parts = name.split(".");
  return parts.slice(1).map((p) => p.trim().toLowerCase());
}

export function classifyAttachment(input: {
  filename: string | null | undefined;
  contentType?: string | null;
}): AttachmentSafety {
  const filename = input.filename ?? "";
  if (HIDDEN_CHARS_RE.test(filename)) {
    return { level: "blocked", reason: "hidden-characters" };
  }

  const exts = extensionsOf(filename);
  const last = exts[exts.length - 1];
  if (last && DANGEROUS_EXTENSIONS.has(last)) {
    return { level: "blocked", reason: "extension" };
  }
  if (
    exts
      .slice(0, -1)
      .some((e) => DANGEROUS_EXTENSIONS.has(e) && !MIDDLE_SEGMENT_EXEMPT.has(e))
  ) {
    return { level: "blocked", reason: "double-extension" };
  }

  const type = baseType(input.contentType);
  if (DANGEROUS_TYPES.has(type)) {
    return { level: "blocked", reason: "content-type" };
  }

  if ((last && ARCHIVE_EXTENSIONS.has(last)) || ARCHIVE_TYPES.has(type)) {
    return { level: "archive" };
  }
  return { level: "ok" };
}

export function isBlockedAttachment(input: {
  filename: string | null | undefined;
  contentType?: string | null;
}): boolean {
  return classifyAttachment(input).level === "blocked";
}
