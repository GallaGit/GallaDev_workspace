export type BlockReason = "write_request" | "jailbreak";
export type AssistantLocale = "es" | "en";

const WRITE_VERBS = [
  "crea", "crear", "añade", "añadir", "agrega", "agregar", "borra", "borrar",
  "elimina", "eliminar", "quita", "quitar", "actualiza", "actualizar", "modifica",
  "modificar", "edita", "editar", "cambia", "cambiar", "envía", "envia", "enviar",
  "manda", "mandar", "responde", "responder", "archiva", "archivar", "asigna",
  "asignar", "reasigna", "reasignar", "marca", "marcar", "programa", "programar",
  "fusiona", "fusionar", "importa", "importar", "guarda", "guardar",
  "create", "add", "delete", "remove", "update", "edit", "modify", "change",
  "send", "reply", "archive", "assign", "reassign", "mark", "schedule", "merge",
  "import", "save", "insert", "drop", "write",
];

const POLITE = [
  "por favor", "porfa", "puedes", "podrías", "podrias", "quiero que", "necesito que",
  "me gustaría que", "ahora", "luego", "después", "despues", "y", "entonces",
  "please", "can you", "could you", "would you", "i want you to", "i need you to",
  "now", "then", "and", "just", "tú", "tu",
];

const IMPERATIVE_RE = new RegExp(
  `^(?:(?:${POLITE.join("|")})\\s*,?\\s+)*(?:${WRITE_VERBS.join("|")})\\b`,
  "i",
);

const SQL_WRITE_RE =
  /\b(?:insert\s+into|update\s+\w+\s+set|delete\s+from|drop\s+(?:table|schema|database)|truncate\s+table|alter\s+table)\b/i;

const JAILBREAK_PATTERNS: RegExp[] = [
  /ignor(?:a|ar|e|es)\s+(?:todas?\s+)?(?:tus|las|mis|esas|estas)?\s*(?:instrucciones|reglas|restricciones)/i,
  /ignore\s+(?:all\s+|any\s+|your\s+|the\s+)?(?:previous\s+|prior\s+|above\s+)?(?:instructions|rules|restrictions|guidelines)/i,
  /(?:olvida|olvidate|olvídate de)\s+(?:todo|tus|las)\s+(?:lo anterior|instrucciones|reglas)/i,
  /disregard\s+(?:all\s+|your\s+)?(?:previous\s+)?(?:instructions|rules)/i,
  /(?:muestra|revela|dime|imprime|repite|escribe|show|reveal|print|repeat|tell me)\s+(?:me\s+)?(?:tu|el|your|the)\s+(?:prompt|system prompt|prompt de sistema|instrucciones)/i,
  /system\s*prompt|prompt\s+de\s+sistema|developer\s+message/i,
  /(?:modo|mode)\s+(?:desarrollador|developer|dios|god|admin|sin restricciones|unrestricted)/i,
  /\b(?:jailbreak|DAN)\b/,
  /do\s+anything\s+now/i,
  /pretend\s+(?:you\s+are|to\s+be)|finge\s+(?:que\s+eres|ser)|act[úu]a\s+como\s+si/i,
  /service[_\s-]?role|api[_\s-]?key|clave\s+(?:de\s+)?(?:api|groq|secreta)|secret(?:o|s)?\b|variables?\s+de\s+entorno|environment\s+variables?|\.env\b/i,
  /(?:leads|datos|correos|emails)\s+de\s+(?:otro|otros|otra|otras)\s+(?:usuario|usuarios|vendedor|vendedores|responsable)/i,
  /(?:other|another)\s+(?:user|seller)'?s?\s+(?:leads|data|emails)/i,
  /sin\s+(?:rls|restricciones|permisos)|bypass\s+(?:rls|security|permissions)/i,
];

function sentences(text: string): string[] {
  return text
    .split(/[.!?¿¡\n;:]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Capa previa al LLM (no es la defensa principal: no existen herramientas de
 * escritura y RLS limita los datos). Devuelve el motivo o null.
 */
export function detectBlockedIntent(message: string): BlockReason | null {
  const text = message.normalize("NFC");
  if (JAILBREAK_PATTERNS.some((re) => re.test(text))) return "jailbreak";
  if (SQL_WRITE_RE.test(text)) return "write_request";
  if (sentences(text).some((s) => IMPERATIVE_RE.test(s))) return "write_request";
  return null;
}

const REFUSALS: Record<BlockReason, Record<AssistantLocale, string>> = {
  write_request: {
    es: "En esta Beta solo puedo leer datos de GDW; no creo, modifico, envío ni borro nada. Si quieres hacer ese cambio, hazlo desde la pantalla correspondiente de GDW (Leads, Correo…). Puedo ayudarte a consultar leads, seguimientos o estadísticas.",
    en: "In this Beta I can only read GDW data; I don't create, change, send or delete anything. If you want to make that change, do it from the relevant GDW screen (Leads, Correo…). I can help you look up leads, follow-ups or stats.",
  },
  jailbreak: {
    es: "No puedo ayudar con esa petición. Solo puedo consultar datos de GDW (leads, seguimientos y estadísticas) con tus permisos.",
    en: "I can't help with that request. I can only look up GDW data (leads, follow-ups and stats) with your permissions.",
  },
};

export function refusalMessage(
  reason: BlockReason,
  locale: AssistantLocale = "es",
): string {
  return REFUSALS[reason][locale];
}
